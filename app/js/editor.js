// Edit mode (SPEC §9, §13.6): room settings, the furniture catalog (家具を追加 → 家具をえらぶ, マイ家具), the room's
// furniture list and the selected piece's properties: a desk's 部品, the 段と仕切り layout editor (live front view,
// one part of a desk at a time) and マイ家具に保存, plus the keyboard shortcuts.
// Built for mouse and keyboard in the right-hand panel; the same single column works inside the phone's sheet.
// Fields commit on change/blur, never per keystroke. Writes go through `actions`; dialogs and toasts through `ui`.
import { icon } from './icons.js';
import { createPlan, miniPlan } from './plan.js';

const T = Object.freeze({
  kicker: '編集モード',
  topView: '真上から見る',
  angledView: '斜めから見る',
  loading: '部屋を読み込んでいます…',
  loadingPiece: '家具を読み込んでいます…',
  loadError: 'データを読み込めませんでした。ページを再読み込みしてください。',
  noRoomTitle: 'まだ部屋がありません',
  noRoomText: '部屋を作ると、家具を置いていけます。',
  makeRoom: '部屋を作る',
  readOnly: '閲覧のみのため、編集できません。',
  roomHint: '家具を選ぶと、大きさや段を変えられます。選んだ家具は床の上でドラッグして動かせます。',
  addFurniture: '家具を追加',
  addLead: '近い家具を選んで、大きさや段を変えて使います。',
  addPlaces: '家じゅうの収納',
  allFurniture: 'すべての家具を見る',
  mine: 'マイ家具',
  catalog: '家具をえらぶ',
  catalogSearch: '名前でさがす（例：ラック、机）',
  catalogAll: 'すべて',
  catalogNone: (q) => `「${q}」に合う家具はありません。近い家具を選んで、大きさや段を変えてみてください。`,
  mineEmpty: 'まだありません。家具を選んで「マイ家具に保存」を押すと、ここからいつでも追加できます。',
  mineDelete: 'マイ家具から削除',
  saveTemplate: 'マイ家具に保存',
  parts: '部品',
  partsHint: '机の上棚や袖を付けたり外したりできます。段の細かい調整は下の「段と仕切り」でできます。',
  bedPartsHint: '頭の側の棚（宮棚）を付けたり外したりできます。',
  vanityPartsHint: '鏡の裏の収納（ミラーキャビネット）を付けたり外したりできます。「サイズ」の高さを変えると、カウンターの高さが変わります。',
  deskFixed: 'この机は「段と仕切り」で自由に作られているため、部品の切り替えは使えません。',
  mirror: '左右を入れ替える',
  mirrored: '左右を入れ替えました',
  partSwitch: '編集する部品',
  furnitureList: 'この部屋の家具',
  noFurniture: 'まだ家具がありません。「家具を追加」から置いてみましょう。',
  roomSettings: '部屋の設定',
  // design 2026-11-19: 編集モード is split in two, the furniture and the room (its shape, ceiling, doors and windows)
  editPart: '編集するもの',
  partFurniture: '家具',
  partRoom: '部屋',
  roomPartHint: '部屋の形・天井・ドアと窓を直します。3Dの丸いつまみでも動かせます。家具はうすく表示され、ここでは選べません。',
  roomName: '部屋の名前',
  floor: '床',
  addRoom: '部屋を追加',
  deleteRoom: 'この部屋を削除',
  pickRoom: '編集する部屋',
  pickFurniture: '編集する家具',
  sampleRemove: 'サンプルの物をまとめて削除',
  kbdHint: '床の上でドラッグして移動 · 矢印キーで1cm（Shiftで10cm）· Rで回転',
  touchHint: '床の上でドラッグして動かせます',
  kbdHintTop: '天板の上でドラッグして移動 · 矢印キーで1cm（Shiftで10cm）· Rで回転',
  touchHintTop: '天板の上でドラッグして動かせます',
  kbdHintCell: '段の中でドラッグして移動 · 矢印キーで1cm（Shiftで10cm）· Rで回転',
  touchHintCell: '段の中でドラッグして動かせます',
  wallHint: '壁に付ける家具です。床からの高さを変えられます',
  overlapFloor: 'ほかの家具と重なっています。床の上でドラッグするか、壁からの距離を変えて動かしてください。',
  overlapFloating: 'ほかの家具と重なっています。ドラッグするか、壁からの距離や床からの高さを変えて動かしてください。',
  name: '名前',
  size: 'サイズ',
  position: '位置（壁からの距離）',
  floorHeight: '床からの高さ',
  place: '置き場所',
  placeFloor: '床',
  placeHelp: 'ドラッグで、ほかの家具の上に載せたり床に戻したりもできます',
  placeHelpCell: '段の中の箱は、ここでほかの段や床に移せます',
  putOnTop: 'この上に置く',
  putInside: 'この中に置く',
  insideCell: '段',
  rotation: '向き',
  color: '色',
  customColor: 'ほかの色を選ぶ',
  layout: '段と仕切り',
  duplicate: '複製',
  remove: '削除',
  addRow: '段を追加',
  evenRows: '高さをそろえる',
  evenCells: '幅をそろえる',
  cellsToggle: '区画ごとの設定',
  numberOnly: '数字で入力してください',
  singleRow: '段が1つのときは、家具の高さで決まります',
  // 段と仕切り's quiet notes on how a piece draws its doors and its wagon look (design 2026-11-06 §5.1)
  tallDoorsNote: '同じ列で上下に続く扉は、1枚の扉になります。',
  cupboardNote: '上から続く扉だけの段は、ガラス扉になります。',
  mirrorLeftNote: '左の列の扉は、表が鏡になります。',
  mirrorAllNote: '扉の表は鏡になります。',
  closedVoidsNote: '「なし」にした区画は、前板でふさがれます。',
  mirrorcabNote: '扉はすべて鏡になります。「なし」にした区画は、物をしまわない鏡になります。',
  sideNote: '棚は左の側面に開いています。棚を選ぶと、ワゴンごと手前に引き出されます。',
  sideOffNote: 'すべての段を、仕切りのない棚にすると、左の側面から出し入れするワゴンになります。',
  laundryNote: '引き出しは、細い枠に入ったかごになります。いちばん上のかごは枠の上に出ます。',
  laundryOffNote: '扉の段があると、かごではなく箱型のワゴンになります。',
  binsNote: '引き出しは、前板のないボックスになります。',
  // …and on the pieces of 収納のしかたがちがう家具 (design 2026-11-12 §4.2)
  slideOffNote: 'どの段も同じ数の「棚」で、列がそろっていると、前の棚が左右に動くスライド式になります。',
  foldOffNote: '中がすべて「棚」か「ハンガー掛け」のとき、折れ戸が付きます。',
  // ハンガーラックの形 (design 2026-11-18 §2): a コーナーハンガーラック drawn as a plain rack
  cornerOffNote: 'どの段も区画が2つ以上あると、左の区画が横のパイプ、ほかが奥のパイプのL字になります。',
  lidNote: (cover) => `「ふた」はいちばん上の段だけです。ふたを開けると、${cover}ごと床板が上がります。`,
  lidShutNote: '奥行きが足りないため、引き出しが奥まで入ります。「ふた」は開きません。',
  generic: 'うまくいきませんでした。もう一度お試しください。',
  missing: 'この家具は見つかりませんでした。ほかの画面で削除された可能性があります。',
  deleted: '削除しました',
  duplicated: '複製しました',
  // 部屋の形 (design 2026-11-05 §7.8) and the furniture view's new parts (§7.9)
  shape: '部屋の形',
  editShape: '形を直す',
  shapeLead: '角をドラッグして動かせます。壁を押すと押し出し、角を押すと斜めに切れます。長さや角度は数字でも直せます。',
  planLabel: '上から見た部屋の形',
  planFront: '手前',
  wallLength: '長さ',
  wallHelp: '長さを変えると、この壁の終わりの角が動きます。ほかの壁は向きを変えずに伸び縮みします。',
  addCorner: '角を足す',
  undo: '戻す',
  planBig: '図を大きく',
  slotHint: '図の中の壁（辺）か角をタップすると、ここで長さや角度を直せます。',
  planSmall: '元の大きさ',
  planFit: '全体を表示',
  planPieces: '家具を表示',
  redo: 'やり直す',
  undoBar: '部屋の変更を戻す・やり直す',
  undoDone: '1つ前に戻しました',
  redoDone: 'やり直しました',
  cornerAngle: '角度（内側）',
  cornerHelp: '角度を変えると、次の壁の向きが変わります。',
  removeCorner: 'この角を消す',
  // 斜めの天井 (design 2026-11-11)
  ceiling: '天井',
  ceilingFlat: '水平',
  ceilingSloped: '斜め',
  slopeLow: '壁ぎわの高さ',
  ceilHeight: '天井の高さ',
  wallHeight: 'この壁の高さ',
  cornerHeight: '角の高さ',
  cornerHeightHelp: '天井の高さより低くすると、この角の縦の辺が短くなり、両どなりの壁の上のふちと天井がこの角へ向かって下がります。',
  cornerHeightInner: '内側にへこんだ角や、まっすぐな壁の途中の角は、高さを変えられません。',
  wallHeightHelp: '天井の高さより低くすると、天井がこの壁から部屋の反対側へ向かって斜めになります。',
  wallHeightOver: (h) => `天井の高さ（${h}cm）より高くはできません。先に天井の高さを上げてください。`,
  ceilHeightHelp: '水平な天井と、斜めにしていない壁の高さです。部屋全体で同じです。',
  slopeRun: '斜めの幅',
  slopeHelp: '壁ぎわの高さから、斜めの幅だけ部屋の中へ進むと、水平な天井の高さになります。',
  ceilingTemplates: '天井の形',
  ceilingTemplatesHelp: '屋根裏のように、天井を斜めにします。家具は動きません。',
  atticOne: '屋根裏（片側が斜め）',
  atticTwo: '屋根裏（両側が斜め）',
  ceilingLevel: '天井を水平に',
  ceilingSaved: '天井の形を変えました',
  ceilingSame: 'もうこの天井の形になっています。',
  ceilingReplaceTitle: (label) => `今の天井を「${label}」に置き換えますか？`,
  ceilingReplaceBody: '今の斜めの天井（壁ぎわの高さ・斜めの幅）は使わなくなります。',
  ceilingFlatTitle: '斜めの天井をなくして、天井を水平にしますか？',
  ceilingFlatOk: '水平にする',
  // 下がり天井 (design 2026-11-18)
  drops: '下がり天井',
  dropsHelp: '梁やエアコンのまわりなど、天井が箱のように下がっているところです。家具は動きません。',
  dropsNone: 'まだありません。',
  dropAdd: '下がり天井を足す',
  dropRemove: 'この下がり天井を消す',
  dropLeft: '左の壁から',
  dropBack: '奥の壁から',
  dropWidth: '横幅',
  dropDepth: '奥行き',
  dropLow: '下の高さ（床から）',
  dropTooLow: '天井が低すぎるため、下がり天井を足せません。',
  // 壁を押し出す・角を斜めに切る (design 2026-11-15)
  pushTitle: '壁を押し出す',
  pushHelp: '図の黄色の範囲を青い丸で外へ引くと出っ張り、中へ押すとへこみます。①②を違う長さにすると斜めの壁になります。中へは − を付けます。',
  pushFrom: '壁の始まりから',
  pushWidth: '押し出す幅',
  pushD1: '①側の出す長さ',
  pushD2: '②側の出す長さ',
  cutTitle: '角を斜めに切る',
  cutHelp: '図の青い丸を部屋の内側へ引くと、この角が斜めの壁になります。①は前の壁、②は次の壁に沿った長さです。へこんだ角では、すき間を斜めに埋めます。',
  cutC1: '①側の長さ',
  cutC2: '②側の長さ',
  editApply: 'この形にする',
  editCancel: 'やめる',
  editWaiting: '形を変えている途中です。「この形にする」か「やめる」を押してください。',
  templates: 'ひな形から作る',
  templatesHelp: '今の全体の大きさで、その形にします。',
  freeDraw: '自由に描く',
  drawHelp: '上から見た図で、部屋の角を順に押して形を描きます。',
  redraw: '描き直す',
  drawing: '部屋の角を順に押してください。最初の角を押すと形が閉じます。',
  drawUndo: 'ひとつ戻す',
  drawStop: 'やめる',
  drawn: '部屋の形を描き直しました',
  // ドア・窓 (design 2026-11-12)
  openings: 'ドア・窓',
  openingsNone: 'この壁にドアや窓はありません。',
  openingAdd: 'この壁に足す',
  openingOffset: '左からの距離',
  openingWidth: '幅',
  openingHeight: '高さ',
  openingSill: '床からの高さ',
  openingHelp: '距離は、部屋の中から壁を見たときの左の端からです。',
  openingMove: '動かす',
  openingMoveHelp: '3Dでつかんで動かすこともできます。ふちの丸を引くと大きさが変わります。',
  openingStop: 'これ以上は動かせません。',
  moveLeft: '左へ1cm', moveRight: '右へ1cm', moveUp: '上へ1cm', moveDown: '下へ1cm',
  openingSwing: '開く向き',
  openingHinge: '吊元（ちょうつがいの側）',
  // (design 2026-11-15 §2, §3)
  doorKind: 'ドアの種類',
  windowKind: '窓の種類',
  openingSide: '戸のある側',
  pairBig: '大きい扉の側',
  slideTo: '開ける側（戸が動く側）',
  pocketTo: '引き込む側',
  windowOpen: '開け方',
  inSlide: '引き戸の動く範囲に入っています。戸が家具に当たります。',
  removeDoor: 'このドアを消す',
  removeWindow: 'この窓を消す',
  openingWait: '部屋の形を保存しています。少し待ってから、もう一度どうぞ。',
  inSwing: 'ドアの開く範囲に入っています。ドアが家具に当たります。',
  openingsCut: '天井より高いドア・窓は、天井までを表示します。',
  openingsHidden: (n) => `ドア・窓${n}個は天井より上になるため、表示されません（天井を高くすると戻ります）。`,
  reshapeTitle: '部屋の形を変えますか？',
  reshapeOk: '形を変える',
  dropsLost: (n) => `下がり天井が${n}つなくなります（新しい部屋の外になるため）。`,
  slopesLost: (n) => `斜めの天井が${n}つなくなります（その壁がなくなるか、壁の線が部屋の中を通るようになるため）。`,
  replaceBody: '今の部屋の形は使わなくなります。',
  replaceOk: '置き換える',
  positionShaped: '位置（部屋の端からの距離）',
  overlapFloorShaped: 'ほかの家具と重なっています。床の上でドラッグするか、部屋の端からの距離を変えて動かしてください。',
  overlapFloatingShaped: 'ほかの家具と重なっています。ドラッグするか、部屋の端からの距離や床からの高さを変えて動かしてください。',
  sizeShaped: 'この部屋の形に収まらない大きさです',
  rotationField: '向き（度）',
  slanted: '斜め向き',
  align: '壁に沿わせる',
  aligned: '壁に沿わせました',
  boxesTop: 'この上の箱',
  boxesIn: 'この中の箱',
  boxesBoth: 'この上と中の箱',
  onTheTop: '天板の上',
});

const FACING = { 0: '正面が手前向き', 90: '正面が右向き', 180: '正面が奥向き', 270: '正面が左向き' };
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const TILTS = [-1.6, -0.6, 0.8, 1.5];
const NOTE_MS = 4500;
const BED_STYLES = new Set(['bed', 'slatbed', 'loftbed', 'liftbed', 'pipebed', 'bunkbed', 'lidbed']);
// The piece each catalog section shows on its button in 家具を追加 (else the section's first preset); a place's is its
// first preset.
const TYPICAL = { desk: 'desk', bed: 'bed', shelf: 'bookshelf', storage: 'chest', small: 'drawercase', other: 'custom',
  kitchen: 'cupboard', washroom: 'vanity', entrance: 'shoebox', living: 'tvboard' };
const PART_KEY = 'shimai.editor.part';        // localStorage: 家具 or 部屋, the part of 編集モード last shown
const CATALOG_KEY = 'shimai.editor.catalog';  // localStorage: the catalog chip last shown
const PEDESTAL_KINDS = ['drawer', 'shelf', 'door'];
const ON_OFF = [['off', 'なし'], ['on', 'あり']]; // a part's toggle in 部品
// A floor plan seen from above (icons.js has no such glyph).
const PLAN_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"'
  + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M3.5 10h6V3.5M14.5 20.5V15h6"/></svg>';
// 壁に沿わせる: a piece with its back against a wall.
const ALIGN_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"'
  + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<path d="M4 3.5v17"/><rect x="7.5" y="7" width="7" height="10" rx="1"/><path d="M20 12h-3.5m1.6-2.2L16.5 12l1.6 2.2"/></svg>';

// ------------------------------------------------------------------------------------------ helpers

let doc = globalThis.document;
let uidCounter = 0;
const uid = (prefix) => `ed-${prefix}-${(uidCounter += 1)}`;

function h(tag, props, ...children) {
  const node = doc.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v; // trusted strings only (icons)
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) node.append(c);
  return node;
}

function ic(name, size = 18, cls = 'ed-ic') {
  return h('span', { class: cls, 'aria-hidden': 'true', html: icon(name, size) });
}

function btn(cls, iconName, label, attrs = {}) {
  return h('button', { type: 'button', class: `ed-btn ${cls}`, ...attrs }, iconName ? ic(iconName, 18) : null,
    label ? h('span', { text: label }) : null);
}

function iconBtn(iconName, label, cls = '') {
  return h('button', { type: 'button', class: `ed-ibtn ${cls}`.trim(), 'aria-label': label, title: label }, ic(iconName, 18));
}

function setText(node, text) {
  const t = String(text ?? '');
  if (node.textContent !== t) node.textContent = t;
}

function setAttr(node, name, value) {
  if (value == null || value === false) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
    return;
  }
  const v = value === true ? '' : String(value);
  if (node.getAttribute(name) !== v) node.setAttribute(name, v);
}

function show(node, visible) {
  if (node.hidden === !!visible) node.hidden = !visible;
}

// A button that cannot be used right now but keeps the keyboard focus: aria-disabled, and its click handler checks
// isOff. A disabled button would drop the focus to <body>, where the arrow keys move the selected piece.
const SVG_NS = 'http://www.w3.org/2000/svg';
const setOff = (node, off) => setAttr(node, 'aria-disabled', off ? 'true' : null);
const isOff = (node) => node.getAttribute('aria-disabled') === 'true';

// True when any dependency differs (by identity) from the previous call for this holder.
function changed(holder, deps) {
  const prev = holder.__deps;
  if (prev && prev.length === deps.length && prev.every((d, i) => d === deps[i])) return false;
  holder.__deps = deps;
  return true;
}

// Reuses children by key, keeps list order and gives focus back to an element that was moved.
function syncKeyed(parent, list, keyOf, create, update) {
  const active = doc.activeElement;
  const focused = active && parent.contains(active) ? active : null;
  const existing = new Map();
  for (const child of Array.from(parent.children)) existing.set(child.dataset.key, child);
  let index = 0;
  for (const item of list) {
    const key = String(keyOf(item));
    let node = existing.get(key);
    if (node) existing.delete(key);
    else {
      node = create(item);
      node.dataset.key = key;
    }
    update(node, item, index);
    const at = parent.children[index];
    if (at !== node) parent.insertBefore(node, at || null);
    index += 1;
  }
  for (const node of existing.values()) node.remove();
  if (focused && focused.isConnected && doc.activeElement !== focused) focused.focus({ preventScroll: true });
}

function setOptions(select, options) {
  const sig = options.map((o) => `${o.value}\u0001${o.label}\u0001${o.disabled ? 1 : 0}`).join('\u0002');
  if (select.__sig === sig) return;
  select.__sig = sig;
  select.__held = null; // steps taken with the keys on the old list are dropped (createSelect)
  select.replaceChildren(...options.map((o) => h('option', { value: o.value, disabled: !!o.disabled, text: o.label })));
}

function setValue(select, value) {
  // Steps taken with the keys (createSelect) wait while the value they started from stays, and are dropped once it changes.
  if (select.__held != null && select.__held === value) return;
  select.__held = null;
  for (const o of select.options) if (o.value === value && !o.selected) o.selected = true;
}

const isComposing = (e) => e.isComposing || e.keyCode === 229;
const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(String(c ?? '')) ? String(c).toLowerCase() : null);
const pct = (v) => `${(Math.max(0, v) * 100).toFixed(3)}%`;
const sum = (list) => list.reduce((s, v) => s + v, 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round1 = (v) => Math.round(v * 10) / 10;
const round4 = (v) => Math.round(v * 1e4) / 1e4;

function isTypingTarget(t) {
  if (!t || t.nodeType !== 1) return false;
  if (t.isContentEditable) return true;
  if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'color'].includes(t.type);
}

// Accepts what people type: full-width digits, "120cm", "１２０．５", a long-vowel mark used as a minus.
export function parseCm(raw) {
  const s = String(raw ?? '').normalize('NFKC').trim()
    .replace(/[ー−‐‑–—―]/g, '-')
    .replace(/[\s,]/g, '')
    .replace(/(cm|センチ(メートル)?)$/i, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return round1(Number(s));
}

function columnWord(i, n) {
  if (n <= 1) return '区画';
  if (n === 2) return ['左', '右'][i] ?? '';
  if (n === 3) return ['左', '中', '右'][i] ?? '';
  return `左から${i + 1}`;
}

// Sets sizes[i] to `target`; the sizes after it (before it, for the last one) give or take the difference in
// proportion, so the total stays the same. Returns { sizes } or { range: [lo, hi] } when the target cannot fit.
export function redistribute(sizes, i, target, min) {
  const n = sizes.length;
  const total = sum(sizes);
  const absorb = [];
  for (let j = 0; j < n; j += 1) if (i < n - 1 ? j > i : j < i) absorb.push(j);
  const fixed = i < n - 1 ? sum(sizes.slice(0, i)) : 0;
  const hi = total - fixed - absorb.length * min;
  if (!(target >= min - 1e-6 && target <= hi + 1e-6)) return { range: [min, Math.max(min, hi)] };
  const out = sizes.slice();
  out[i] = target;
  let free = absorb.slice();
  let rest = total - fixed - target;
  // Shares that would fall below the minimum are pinned to it; the others split what is left.
  for (let guard = 0; guard <= n && free.length; guard += 1) {
    const base = sum(free.map((j) => sizes[j]));
    const share = (j) => (base > 0 ? (sizes[j] * rest) / base : rest / free.length);
    const low = free.filter((j) => share(j) < min);
    if (!low.length) {
      for (const j of free) out[j] = share(j);
      break;
    }
    for (const j of low) out[j] = min;
    rest -= low.length * min;
    free = free.filter((j) => !low.includes(j));
  }
  return { sizes: out };
}

// Relative weights for sizes in cm: average 1, kept inside the model's weight limits where possible.
export function toWeights(sizes, limits) {
  const total = sum(sizes) || 1;
  let k = sizes.length / total;
  const lo = limits.weightMin / Math.max(1e-6, Math.min(...sizes));
  const hi = limits.weightMax / Math.max(1e-6, Math.max(...sizes));
  if (lo <= hi) k = clamp(k, lo, hi);
  return sizes.map((s) => clamp(round4(s * k), limits.weightMin, limits.weightMax));
}

// ------------------------------------------------------------------------------------- front views

function placeCell(node, c, W, H) {
  node.style.left = pct((c.x0 + W / 2) / W);
  node.style.width = pct((c.x1 - c.x0) / W);
  node.style.top = pct((H - c.y1) / H);
  node.style.height = pct((c.y1 - c.y0) / H);
}

function frontVars(node, f) {
  const W = Math.max(1, Number(f.width) || 1);
  const H = Math.max(1, Number(f.height) || 1);
  node.style.setProperty('--fw', String(W));
  node.style.setProperty('--fh', String(H));
  const color = safeColor(f.color);
  if (color) node.style.setProperty('--f-color', color);
  else node.style.removeProperty('--f-color');
  return { W, H };
}

// Merged x-ranges of a desk top's rects (seen from the front, the L字 wing's rect lies behind the main one).
function topSpans(rects) {
  const out = [];
  for (const r of [...rects].sort((a, b) => a.x0 - b.x0)) {
    const last = out[out.length - 1];
    if (last && r.x0 <= last.x1 + 0.01) last.x1 = Math.max(last.x1, r.x1);
    else out.push({ x0: r.x0, x1: r.x1 });
  }
  return out;
}

// A wagon's body on two casters, lifted by their gap (from the frame's bottom, as in the scene).
const casterGap = (p) => Math.min(4, p.m.bottom * 0.6);
function onCasters(list, p) {
  const lift = casterGap(p);
  list.push({ shape: 'part', role: p.role, x0: p.x0, x1: p.x1, y0: p.y0 + lift, y1: p.y1 });
  if (lift <= 0) return;
  const d = Math.min(lift, (p.x1 - p.x0) / 4);
  list.push({ shape: 'caster', x0: p.x0 + 1, x1: p.x0 + 1 + d, y0: p.y0, y1: p.y0 + d });
  list.push({ shape: 'caster', x0: p.x1 - 1 - d, x1: p.x1 - 1, y0: p.y0, y1: p.y0 + d });
}

// A glass case's door cells in runs, as the scene merges them into one tall glass door (one column, the same x-range
// ± 0.5 cm, consecutive rows): a pane behind each run's cells, so the shelves between them show through it.
function glassPanes(cells) {
  const doors = cells.filter((c) => c.kind === 'door').sort((a, b) => a.row - b.row);
  const runs = new Map();
  for (const c of doors) {
    const above = doors.find((q) => q.row === c.row - 1 && Math.abs(q.x0 - c.x0) <= 0.5 && Math.abs(q.x1 - c.x1) <= 0.5);
    const run = above ? runs.get(above.id) : { x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 };
    run.y0 = Math.min(run.y0, c.y0);
    runs.set(c.id, run);
  }
  return [...new Set(runs.values())].map((r) => ({ shape: 'glass', ...r }));
}

// The leaves of a piece (model.doorLeaves) under its cells (design 2026-11-06 §6): one entry per leaf — its face, its
// knob side ('end': at the right, hinge left) and height (ky, from the top), `full` for a mirror cabinet's door — then
// every cell, a leaf's cells marked one | top | mid | bottom with the leaf's face, so CSS draws them see-through.
function pushLeafEntries(list, leaves, cells) {
  const marks = new Map();
  for (const L of leaves) {
    const e = { shape: 'leaf', face: L.face, side: L.hinge === 'left' ? 'end' : 'start',
      ky: Math.round(((L.y1 - L.knob) / (L.y1 - L.y0)) * 1e4) / 1e4, x0: L.x0, x1: L.x1, y0: L.y0, y1: L.y1 };
    if (L.full) e.full = true;
    list.push(e);
    L.cells.forEach((id, i) => marks.set(id, {
      leaf: L.cells.length === 1 ? 'one' : i === 0 ? 'top' : i === L.cells.length - 1 ? 'bottom' : 'mid', face: L.face }));
  }
  for (const c of cells) list.push(marks.has(c.id) ? { cell: c, ...marks.get(c.id) } : { cell: c });
}

// 洗面化粧台: each part (the base, the cabinet on it), the counter band, a fixed mirror for each 「なし」 cell of the
// cabinet (a leaf without a knob, and no cell entry), then the doors as leaves (model.vanityLeaves) and the cells.
function vanityShapes(model, f, cells, list) {
  const parts = model.furnitureParts(f);
  for (const p of parts) list.push({ shape: 'part', role: p.role, x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 });
  const top = model.counterLayout(f);
  if (top) list.push({ shape: 'top', x0: top.x0, x1: top.x1, y0: top.y0, y1: top.y1 });
  const cab = new Set(parts.filter((p) => p.role === 'mirrorcab').map((p) => p.key));
  const fixed = cells.filter((c) => c.kind === 'void' && cab.has(c.part));
  for (const c of fixed) list.push({ shape: 'leaf', face: 'mirror', full: true, side: null, ky: null, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 });
  const shown = new Set(fixed.map((c) => c.id));
  pushLeafEntries(list, model.vanityLeaves(f, cells), cells.filter((c) => !shown.has(c.id)));
  return { parts: true, list };
}

// センターテーブル: the front legs, the apron, the top band, then the cells (its 「なし」 is the open space under it).
function tableShapes(model, f, cells, list) {
  const t = model.tableLayout(f);
  const [l0, l1] = t.legs;                                  // the front pair is what a front view shows
  for (const l of [l0, l1]) list.push({ shape: 'part', role: 'leg', x0: l.x0, x1: l.x1, y0: 0, y1: t.top.y0 });
  list.push({ shape: 'part', role: 'main', x0: l0.x0, x1: l1.x1, y0: t.apron.y0, y1: t.apron.y1 });
  list.push({ shape: 'top', x0: l0.x0, x1: l1.x1, y0: t.top.y0, y1: t.top.y1 });
  for (const c of cells) list.push({ cell: c });
  return { parts: true, list };
}

// Drawn over the cells of a wagon look (model.wagonLook): a ランドリーワゴン's steel frame (a post at each side from the
// caster gap to the frame's top; a bar there, under every basket or shelf and at the frame's top) and a すき間ワゴン's
// handle on its front panel. [] for every other piece.
function lookShapes(model, f, p, W, H) {
  const wl = model.wagonLook(f);
  if (!wl) return [];
  if (wl.look === 'side') {
    const hw = Math.max(1.2, W * 0.08);
    return [{ shape: 'handle', x0: -hw / 2, x1: hw / 2, y0: wl.handle.y0, y1: wl.handle.y1 }];
  }
  const t = Math.max(0.8, W * 0.025);
  const lift = casterGap(p);                                 // round 1's caster gap
  const out = [-W / 2, W / 2 - t].map((x0) => ({ shape: 'bar', x0, x1: x0 + t, y0: lift, y1: wl.frameTop }));
  for (const y of [lift + t, ...wl.rings, ...(wl.frameTop < H - 0.01 ? [wl.frameTop] : [])]) {
    out.push({ shape: 'bar', x0: -W / 2, x1: W / 2, y0: y - t, y1: y });
  }
  return out;
}

// A steel rack's round-2 bands (M10): a シューズラック's wooden top; a ランドリーラック's open floor under an all-「なし」
// row (no wire shelf there, so the washer space reaches the floor).
function rackBands(model, f, cells, inner, W, H, fm, band) {
  const pre = model.PRESETS[f.type] ?? {};
  if (pre.woodTop === true) band('top', { x0: -W / 2, x1: W / 2 }, H - fm.top, H);
  if (pre.openVoid !== true) return;
  const rows = [...new Map(cells.map((c) => [c.row, c])).values()];    // one cell per row, top → bottom
  rows.forEach((r, i) => {
    if (cells.every((c) => c.row !== r.row || c.kind === 'void')) band('open', inner, rows[i + 1]?.y1 ?? 0, r.y0);
  });
}

// What a front view's 「なし」 cells are: 'closed' (M4: fixed panels; a 床板下のふた bed's base is closed boards too),
// 'mirror' (a mirror cabinet shown on its own: fixed mirrors under the editor's cells) or null (open space, as today).
const voidsOf = (model, f) => (model.frontRule(f)?.closed || model.styleOf(f) === 'lidbed' ? 'closed'
  : model.styleOf(f) === 'vanity' && f?.partRole === 'mirrorcab' ? 'mirror' : null);

// What lies on a bed's base: its mattress, or the mats of a 畳ベッド (look tatami on a 床板下のふた bed).
const bedCover = (model, f) => (model.styleOf(f) === 'lidbed' && model.lookOf(f) === 'tatami' ? 'tatami' : 'mattress');

// ハンガーラックの形 (design 2026-11-18 §4; the twin of ui.js / editor.js): what a rack with a look stands on, under its
// cells. An A型, a コーナー and a カバー付き rack: open under the lowest board (feet, no casters); a 突っ張り rack: open
// under the lowest and over the highest board, with a pad (bar) at each end of each pole; a 壁付け hanger: its frame.
function hangerLookShapes(model, f, inner, W, H, fm, band, list) {
  const look = model.lookOf(f);
  if (look === 'tension') {
    band('open', inner, 0, fm.bottom);
    band('open', inner, H - fm.top, H);
    const pw = Math.min(fm.side * 2, W / 4), ph = Math.min(fm.bottom, fm.top, H / 8) * 0.5;
    for (const x0 of [-W / 2, W / 2 - pw]) {
      list.push({ shape: 'bar', x0, x1: x0 + pw, y0: 0, y1: ph });
      list.push({ shape: 'bar', x0, x1: x0 + pw, y0: H - ph, y1: H });
    }
  } else if (look !== 'wall') {
    band('open', inner, 0, fm.bottom * 0.55);
  }
}

// What the rules of 収納のしかたがちがう家具 draw over a piece's cells (design 2026-11-12 §4.1; ui.js withVariants): `list`
// with a shape right before the first cell it covers and a mark on the cells.
//   フラップ扉 (model.flapRuns): { shape: 'flap' } per run; its cells leaf one | top | mid | bottom, face 'flap'
//   a 床板下のふた bed (model.lidBedLayout): a ふた that has no compartment under the deck face 'closed'
//   折れ戸 (model.foldRule): { shape: 'fold', side, ky } per pair ('end': hinged left; ky: the knob's height from the
//     top, where the 3D view puts it); the cells behind face 'fold'
//   スライド式本棚 (model.slideFront): { shape: 'rail' } along the top and the bottom of the opening, { shape: 'unitbox' }
//     per front unit; the back shelf's cells face 'back'
//   ガラスの引き戸 (model.glassSlideRows): those rows' cells face 'glass'
// The same list for the 68 older presets: every rule starts at a gate they lack (a flap cell, the style, a flag).
function withVariants(model, f, cells, list) {
  const marks = new Map();                                   // cell id → what its entry gains
  const before = new Map();                                  // cell id → the shapes right before its entry
  const put = (id, shape) => before.set(id, [...(before.get(id) ?? []), shape]);
  const byId = new Map(cells.map((c) => [c.id, c]));
  for (const run of model.flapRuns(f, cells)) {
    put(run.cells[0], { shape: 'flap', x0: run.x0, x1: run.x1, y0: run.y0, y1: run.y1 });
    run.cells.forEach((id, i) => marks.set(id, {
      leaf: run.cells.length === 1 ? 'one' : i === 0 ? 'top' : i === run.cells.length - 1 ? 'bottom' : 'mid', face: 'flap' }));
  }
  for (const id of model.lidBedLayout(f)?.closed ?? []) marks.set(id, { face: 'closed' });
  const fold = model.foldRule(f, cells);
  if (fold) {
    const h = fold.y1 - fold.y0;
    const knob = h > 40 ? Math.min(Math.max(98, fold.y0 + 12), fold.y1 - 12) : (fold.y0 + fold.y1) / 2;
    const ky = Math.round(((fold.y1 - knob) / h) * 1e4) / 1e4;
    for (const p of fold.pairs) {
      put(fold.cells[0], { shape: 'fold', side: p.hinge === 'left' ? 'end' : 'start', ky, x0: p.x0, x1: p.x1, y0: fold.y0, y1: fold.y1 });
    }
    for (const id of fold.cells) marks.set(id, { face: 'fold' });
  }
  const sf = model.slideFront(f, cells);
  if (sf) {
    const back = sf.back.cells.map((id) => byId.get(id));     // top → bottom
    const y0 = back[back.length - 1].y0, y1 = back[0].y1;
    const t = Math.min(0.5, (y1 - y0) / 4);                   // the rails' height (the 3D view's)
    const first = sf.units[0].cells[0];                       // column 0 is a unit: the piece's first cell
    put(first, { shape: 'rail', x0: sf.back.x0, x1: sf.back.x1, y0: y1 - t, y1 });
    put(first, { shape: 'rail', x0: sf.back.x0, x1: sf.back.x1, y0, y1: y0 + t });
    for (const u of sf.units) put(u.cells[0], { shape: 'unitbox', x0: u.x0, x1: u.x1, y0, y1 });
    for (const id of sf.back.cells) marks.set(id, { face: 'back' });
  }
  const glass = model.glassSlideRows(f, cells);
  if (glass.length) {
    for (const c of cells) if ((c.partRole ?? 'main') === 'main' && glass.includes(c.row)) marks.set(c.id, { face: 'glass' });
  }
  // カバー付きハンガーラック (design 2026-11-18 §4): the cover's front over every cell, the cells behind it see-through
  if (model.lookOf(f) === 'cover' && cells.length) {
    const fm = model.frameMetrics(f);
    const W = Math.max(1, Number(f.width) || 1), H = Math.max(1, Number(f.height) || 1);
    put(cells[0].id, { shape: 'cover', x0: -W / 2, x1: W / 2, y0: fm.bottom * 0.55, y1: H });
    for (const c of cells) marks.set(c.id, { face: 'cover' });
  }
  if (!marks.size && !before.size) return list;
  return list.flatMap((e) => {
    const id = e.cell?.id;
    if (id == null) return [e];
    return [...(before.get(id) ?? []), marks.has(id) ? { ...e, ...marks.get(id) } : e];
  });
}

// A leaf's attributes on a node: the cell's place in its leaf, the knob's side and height, a full mirror.
function leafAttrs(node, e) {
  if (e.leaf) node.dataset.leaf = e.leaf;
  if (e.side) node.dataset.side = e.side;
  if (e.full) node.dataset.full = '';
  if (e.ky != null) node.style.setProperty('--ky', String(e.ky));
}

// Everything a front view of `f` paints, back to front, in furniture-local cm like model.computeCells: { cell, face? }
// entries and shapes { shape, x0, x1, y0, y1, role }, the same picture as the view mode's front view (ui.js). With
// `parts` the frame is no filled box: a parts desk is its parts, each under its own cells (a wagon covers the knee
// space), with the top board as a thin bar; a parts bed is the bed on its main part with the 宮棚 rising at +x; a
// wagon is its body on casters. Beds get their mattress (a loft bed's lies on the deck, under the guard; a bunk bed has
// two; a 畳ベッド has mats: shape 'tatami'); a hanger rack or a steel rack is open below its lowest board. An open box's
// top row is its front wall (face 'panel'); a glass case's doors are panes. Over that, what the rules of
// 収納のしかたがちがう家具 draw (withVariants).
export function frontShapes(model, f, W, H) {
  const cells = model.computeCells(f);
  const view = pieceShapes(model, f, cells, W, H);
  return { parts: view.parts, list: withVariants(model, f, cells, view.list) };
}

function pieceShapes(model, f, cells, W, H) {
  const list = [];
  const style = model.styleOf(f);
  if (style === 'vanity') return vanityShapes(model, f, cells, list);     // 洗面化粧台, a parts vanity or a part view
  if (style === 'table') return tableShapes(model, f, cells, list);       // センターテーブル
  if (model.hasParts(f)) {
    const byPart = new Map();
    for (const c of cells) {
      if (!byPart.has(c.part)) byPart.set(c.part, []);
      byPart.get(c.part).push(c);
    }
    if (model.isPartsBed(f)) {
      const bedTop = model.bedTop(f);
      for (const p of model.furnitureParts(f)) {
        const own = byPart.get(p.key) ?? [];
        list.push({ shape: 'part', role: p.role, x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 });
        if (p.role === 'main') {
          const deckTop = own.length ? Math.max(...own.map((c) => c.y1)) : bedTop * 0.6;
          list.push({ shape: bedCover(model, f), x0: p.x0, x1: p.x1, y0: deckTop, y1: bedTop });
        }
        for (const c of own) list.push({ cell: c });
      }
      return { parts: true, list };
    }
    const top = model.deskTop(f);
    for (const p of model.furnitureParts(f)) {
      if (p.role === 'wagon') onCasters(list, p);
      else list.push({ shape: 'part', role: p.role, x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 });
      for (const c of byPart.get(p.key) ?? []) list.push({ cell: c });
      if (p.role === 'main' && top) {
        for (const s of topSpans(top.rects)) list.push({ shape: 'top', x0: s.x0, x1: s.x1, y0: top.y0, y1: top.y1 });
      }
    }
    return { parts: true, list };
  }
  const fm = model.frameMetrics(f);
  const inner = { x0: -W / 2 + fm.side, x1: W / 2 - fm.side };
  const band = (shape, x, y0, y1) => {
    if (y1 > y0 + 0.01) list.push({ shape, ...x, y0, y1 });
  };
  if (style === 'wagon') {
    // One part: the body on casters, open under it (the preview, which draws the frame itself, is cut there).
    const p = model.furnitureParts(f)[0];
    band('open', { x0: -W / 2, x1: W / 2 }, 0, casterGap(p));
    onCasters(list, p);
    for (const c of cells) list.push({ cell: c });
    list.push(...lookShapes(model, f, p, W, H));                          // a wagon look's frame or handle
    return { parts: true, list };
  }
  if (BED_STYLES.has(style)) {
    const deckTop = cells.length ? Math.max(...cells.map((c) => c.y1)) : H * 0.6;
    if (style === 'loftbed') {
      const zone = H - deckTop; // the deck, the mattress on it and the guard rails above
      const deck = zone * 0.14, mat = zone * 0.34, rail = Math.min(zone * 0.1, 4);
      list.push({ shape: 'mattress', ...inner, y0: deckTop + deck, y1: deckTop + deck + mat });
      list.push({ shape: 'open', ...inner, y0: deckTop + deck + mat, y1: H - rail });
    } else if (style === 'bunkbed') {
      // The scene's decks: the lower on the ベッド下 compartment, the upper at u + 0.55·(H − u), each with its front
      // rail (rh high) before the mattress on its slats and open space above (the upper one's under the guard rail).
      const u = deckTop, yu = u + 0.55 * (H - u);
      const rh = Math.min(11, Math.max(6, (yu - u) * 0.16));
      const slat0 = u + rh - 3.5, slat1 = yu + rh - 3.5;
      const top0 = Math.max(slat0 + 4, Math.min(yu - 25, slat0 + 13));
      const top1 = Math.max(slat1 + 4, Math.min(H - 16, slat1 + 13));
      const rail = Math.min((H - yu) * 0.1, 4);
      band('mattress', inner, u + rh, Math.min(top0, yu));
      band('open', inner, top0, yu);
      band('mattress', inner, yu + rh, Math.min(top1, H - rail));
      band('open', inner, top1, H - rail);
    } else {
      list.push({ shape: bedCover(model, f), x0: -W / 2, x1: W / 2, y0: deckTop, y1: H });
    }
  } else if (style === 'hanger' && model.lookOf(f)) {
    hangerLookShapes(model, f, inner, W, H, fm, band, list);              // ハンガーラックの形 (design 2026-11-18 §4)
  } else if (style === 'hanger' || style === 'rack') {
    const gap = style === 'hanger' ? fm.bottom * 0.55 : Math.max(0, fm.bottom - fm.divider);
    if (gap > 0) list.push({ shape: 'open', ...inner, y0: 0, y1: gap });
    if (style === 'rack') rackBands(model, f, cells, inner, W, H, fm, band);
    if (style === 'hanger' && gap > 0) {
      const d = Math.min(gap, fm.side * 2.2);
      list.push({ shape: 'caster', x0: -W / 2, x1: -W / 2 + d, y0: 0, y1: d });
      list.push({ shape: 'caster', x0: W / 2 - d, x1: W / 2, y0: 0, y1: d });
    }
  } else if (model.PRESETS[f.type]?.look === 'glass') {
    list.push(...glassPanes(cells));
  } else if (style === 'case' && model.PRESETS[f.type]?.woodTop === true) {
    band('top', { x0: -W / 2, x1: W / 2 }, H - fm.top, H);                // プラスチックチェスト's wooden top board
  } else if (style === 'box' && model.lookOf(f) === 'tatami') {
    band('tatami', { x0: -W / 2, x1: W / 2 }, H - fm.top, H);             // 畳ユニット: its top is a mat
  }
  const counter = model.counterLayout(f);                                 // システムキッチン's counter band
  if (counter) list.push({ shape: 'top', x0: counter.x0, x1: counter.x1, y0: counter.y0, y1: counter.y1 });
  const rule = model.frontRule(f);
  const leaves = rule && !rule.round1Glass ? model.doorLeaves(f, cells) : [];   // [] for every older preset
  if (leaves.length) pushLeafEntries(list, leaves, cells);
  else {
    const bin = style === 'bin';
    for (const c of cells) list.push(bin && c.row === 0 && c.kind === 'shelf' ? { cell: c, face: 'panel' } : { cell: c });
  }
  return { parts: false, list };
}

// Tiny static front view (catalog, furniture list, a desk's 部品).
function miniFront(model, f) {
  const frame = h('span', { class: 'ed-mini-frame' });
  const root = h('span', {
    class: 'ed-mini', 'aria-hidden': 'true', 'data-style': model.styleOf(f), 'data-look': model.lookOf(f),
    'data-voids': voidsOf(model, f),
  }, frame);
  const { W, H } = frontVars(root, f);
  const view = frontShapes(model, f, W, H);
  frame.classList.toggle('is-parts', view.parts);
  for (const e of view.list) {
    const node = e.cell
      ? h('span', { class: 'ed-mini-cell', 'data-kind': e.cell.kind, 'data-face': e.face, 'data-leaf': e.leaf })
      : h('span', { class: `ed-mini-shape ed-mini-${e.shape}`, 'data-role': e.role, 'data-face': e.face });
    placeCell(node, e.cell ?? e, W, H);
    frame.append(node);
  }
  return root;
}

// "W120 × D60 × H72" (the cm are said once, where it matters).
const dimsText = (model, f) => `W${model.formatCm(f.width)} × D${model.formatCm(f.depth)} × H${model.formatCm(f.height)}`;

// ------------------------------------------------------------------------------------------- fields

// A labelled text or cm field. Commits on change (blur or Enter); Escape puts the stored value back.
// onCommit(raw) returns an error string to keep the typed text with an inline message, anything else when done.
function createField({ label, unit = '', number = false, maxLength, onCommit, onDraft }) {
  const id = uid('f');
  const input = h('input', {
    id, class: 'ed-input', type: 'text', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off',
    enterkeyhint: 'done', maxlength: maxLength,
  });
  if (number) {
    input.inputMode = 'decimal';
    input.classList.add('is-num');
  }
  const msg = h('p', { class: 'ed-msg', id: `${id}-msg`, hidden: true });
  const labelEl = h('label', { class: 'ed-label', for: id }, label,
    unit ? h('span', { class: 'visually-hidden', text: `（${unit}）` }) : null);
  const box = h('span', { class: 'ed-inputbox' }, input, unit ? h('span', { class: 'ed-unit', 'aria-hidden': 'true', text: unit }) : null);
  const root = h('div', { class: 'ed-field' }, labelEl, box, msg);
  const field = { root, input, labelEl, dirty: false, error: '', shown: '' };

  function setMessage(text, kind) {
    clearTimeout(msg.__t);
    setText(msg, text || '');
    show(msg, !!text);
    msg.classList.toggle('is-note', kind === 'note');
  }
  field.setError = (text) => {
    field.error = text || '';
    setMessage(field.error, 'error');
    setAttr(input, 'aria-invalid', field.error ? 'true' : null);
    setAttr(input, 'aria-describedby', field.error ? msg.id : null);
  };
  // A quiet message that does not block, e.g. "moved back inside the room". It fades on its own.
  field.setNote = (text) => {
    if (field.error) return;
    setMessage(text, 'note');
    if (text) msg.__t = setTimeout(() => setMessage('', 'note'), NOTE_MS);
  };
  field.sync = (text, { force = false } = {}) => {
    field.shown = String(text ?? '');
    if (force) field.setError('');
    else if (field.error || (field.dirty && doc.activeElement === input)) return;
    field.dirty = false;
    if (input.value !== field.shown) input.value = field.shown;
  };
  field.revert = () => {
    field.dirty = false;
    field.setError('');
    input.value = field.shown;
    onDraft?.(null);
  };
  field.commit = () => {
    if (!field.dirty || field.committing) return;
    // A dialog the commit opens takes the focus, and that blur would commit (change) a second time.
    field.committing = true;
    let result;
    try {
      result = onCommit(input.value);
    } finally {
      field.committing = false;
    }
    if (typeof result === 'string' && result) {
      field.setError(result);
      return;
    }
    field.dirty = false;
    if (field.error) field.setError('');
    onDraft?.(null);
  };

  input.addEventListener('input', () => {
    field.dirty = true;
    if (field.error) field.setError('');
    else if (!msg.hidden) setMessage('', 'note');
    onDraft?.(input.value);
  });
  input.addEventListener('change', () => field.commit());
  input.addEventListener('keydown', (e) => {
    if (isComposing(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault(); // the key must not go on to press a button of a dialog the commit opens
      field.commit();
      if (!field.error && globalThis.matchMedia?.('(pointer: coarse)').matches) input.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (field.dirty || field.error) field.revert();
      else input.blur();
    } else if (number && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const v = parseCm(input.value);
      if (!Number.isFinite(v)) return;
      e.preventDefault();
      input.value = String(round1(v + (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1)));
      field.dirty = true;
      if (field.error) field.setError('');
      onDraft?.(input.value);
    }
  });
  return field;
}

// A choice from the opened list goes through at once. Closed, the select steps to the next option at each arrow key
// (and type-ahead letter) on Windows and Linux, and says so with a change: those steps go through on Enter or once the
// focus leaves, as typed text does, and Escape takes them back.
function createSelect({ label, hideLabel = false, onChange }) {
  const id = uid('s');
  const select = h('select', { id, class: 'ed-select' });
  const labelEl = h('label', { class: hideLabel ? 'ed-label visually-hidden' : 'ed-label', for: id, text: label });
  const root = h('div', { class: 'ed-field' }, labelEl, h('span', { class: 'ed-select-wrap' }, select));
  let keying = false;   // a key of the select is being handled: a change now is one of its steps
  let before = null;    // the value as that key went down
  select.__held = null; // the value the steps started from while they wait to go through (null: none waiting)
  const commit = () => {
    const from = select.__held;
    select.__held = null;
    if (select.value !== from) onChange(select.value); // steps that came back to where they started change nothing
  };
  const onKey = (e) => {
    if (e.key === 'Enter') return; // (a pick made with Enter in the opened list goes through at once)
    if (select.__held == null) before = select.value;
    keying = true;
    setTimeout(() => { keying = false; });
  };
  select.addEventListener('focus', () => { select.__held = null; });
  select.addEventListener('keydown', (e) => {
    if (select.__held != null && e.key === 'Enter' && !isComposing(e)) {
      e.preventDefault(); // goes through, without opening the list as well
      commit();
    } else if (select.__held != null && e.key === 'Escape') {
      e.preventDefault();
      select.value = select.__held;
      select.__held = null;
    } else onKey(e);
  });
  select.addEventListener('keypress', onKey);
  select.addEventListener('change', () => {
    if (!keying) commit();
    else if (select.__held == null) select.__held = before;
  });
  select.addEventListener('blur', () => { if (select.__held != null) commit(); });
  return { root, select, labelEl };
}

// [−] n [+]   `name` is what it is called when the label alone is not enough (左袖の段数 for 段数).
// The end reached is off (setOff), so a button pressed until it stops keeps the focus.
function createStepper({ label, name = label, min, max, onStep }) {
  const value = h('output', { class: 'ed-step-val', 'aria-live': 'polite' });
  const minus = h('button', { type: 'button', class: 'ed-step', 'aria-label': `${name}を減らす`, title: `${name}を減らす` }, ic('minus', 18));
  const plus = h('button', { type: 'button', class: 'ed-step', 'aria-label': `${name}を増やす`, title: `${name}を増やす` }, ic('plus', 18));
  const labelId = uid('st');
  const group = h('div', { class: 'ed-stepper', role: 'group', 'aria-labelledby': name === label ? labelId : null, 'aria-label': name === label ? null : name },
    minus, value, plus);
  const root = h('div', { class: 'ed-field' }, h('span', { class: 'ed-label', id: labelId, text: label }), group);
  minus.addEventListener('click', () => { if (!isOff(minus)) onStep(-1); });
  plus.addEventListener('click', () => { if (!isOff(plus)) onStep(1); });
  return {
    root, minus, plus,
    set(n) {
      setText(value, String(n));
      setOff(minus, n <= min);
      setOff(plus, n >= max);
    },
  };
}

// A button that steps while it is held (design 2026-11-15 §1): a press steps once, held down it steps again after
// HOLD_FIRST ms, then every HOLD_EVERY ms (HOLD_FAST after HOLD_SPEEDUP), until the pointer is lifted or leaves or a
// step is refused (step() returns false). Enter and Space step once.
const HOLD_FIRST = 400, HOLD_EVERY = 90, HOLD_FAST = 45, HOLD_SPEEDUP = 1500;
function holdRepeat(button, step) {
  let timer = null;
  let started = 0;
  let down = null;      // the pointer held on the button: { id, type }
  let repeated = false; // a touch held long enough to step on its own (its click then steps no more)
  const stop = () => {
    clearTimeout(timer);
    timer = null;
    down = null;
  };
  const tick = () => {
    repeated = true;
    if (step() === false) return stop();
    timer = setTimeout(tick, Date.now() - started > HOLD_SPEEDUP ? HOLD_FAST : HOLD_EVERY);
    return undefined;
  };
  button.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || isOff(button)) return;
    e.preventDefault(); // no text selection, no long-press menu, the focus stays where it is
    stop();
    started = Date.now();
    repeated = false;
    down = { id: e.pointerId, type: e.pointerType };
    // A mouse steps at once. A touch or a pen steps on its click, or once held, so a swipe that starts here and
    // scrolls the sheet (pointercancel) changes nothing.
    if (e.pointerType === 'mouse') {
      repeated = true;
      if (step() !== false) timer = setTimeout(tick, HOLD_FIRST);
    } else timer = setTimeout(tick, HOLD_FIRST);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) button.addEventListener(type, (e) => {
    if (type === 'pointercancel') repeated = true; // (no click comes after a swipe, but never step for it)
    if (!down || e.pointerId === down.id) { clearTimeout(timer); timer = null; down = null; }
  });
  // a finger slid off the button (the touch keeps it captured, so no pointerleave) stops it
  button.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id || !timer) return;
    const r = button.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) stop();
  });
  // a window that loses the focus never hears the button go up
  const win = button.ownerDocument.defaultView;
  win?.addEventListener('blur', stop);
  button.ownerDocument.addEventListener('visibilitychange', stop);
  button.addEventListener('contextmenu', (e) => e.preventDefault());
  button.addEventListener('click', (e) => {
    if (isOff(button)) return;
    if (e.detail === 0) step(); // keys
    else if (!repeated) step(); // a tap: its one step
    repeated = false;
  });
}

// Two or three choices side by side; the pressed button is the stored state.
function createSeg(name, options, onPick) {
  const buttons = options.map(([value, text]) =>
    h('button', { type: 'button', class: 'ed-seg-btn', 'data-value': value, 'aria-pressed': 'false' }, text));
  const group = h('div', { class: 'ed-seg', role: 'group', 'aria-label': name }, buttons);
  group.addEventListener('click', (e) => {
    const b = e.target.closest('[data-value]');
    if (b && b.getAttribute('aria-pressed') !== 'true' && e.detail < 2) onPick(b.dataset.value);
  });
  const root = h('div', { class: 'ed-field' }, h('span', { class: 'ed-label', 'aria-hidden': 'true', text: name }), group);
  return { root, group, set: (v) => { for (const b of buttons) setAttr(b, 'aria-pressed', String(b.dataset.value === v)); } };
}

function section(titleParts, ...children) {
  return h('section', { class: 'ed-sec' }, h('h3', { class: 'ed-sec-title' }, titleParts), children);
}

// The view's title; with more than one choice a transparent native <select> lies over it (chevron shown),
// so the name keeps its real heading and picking another one is a native menu on every device.
function createTitle(label, onPick) {
  const text = h('h2', { class: 'ed-title' });
  const chev = ic('chevronDown', 18, 'ed-ic ed-title-chev');
  const select = h('select', { class: 'ed-title-overlay', 'aria-label': label, hidden: true });
  const root = h('div', { class: 'ed-titlebox' }, text, chev, select);
  select.addEventListener('change', () => onPick(select.value));
  show(chev, false);
  return {
    root,
    set(name, options, value) {
      setText(text, name);
      const many = options.length > 1;
      root.classList.toggle('is-pick', many);
      show(chev, many);
      show(select, many);
      if (many) {
        setOptions(select, options);
        setValue(select, value);
      }
    },
  };
}

// ------------------------------------------------------------------------------------------- editor

export function createEditor(root, { actions, model, ui, onHandles = null, onPart = null }) {
  doc = root.ownerDocument || globalThis.document;
  const win = doc.defaultView || globalThis;
  const appEl = root.closest?.('#app') || doc.getElementById('app');
  const L = model.LIMITS;

  let S = null;                 // the latest state (main mutates it in place)
  let editing = false;
  let destroyed = false;
  let view = '';
  let epoch = 0;                // bumped to re-render sections whose data did not change
  let busy = 0;                 // adds/duplicates in flight
  let addingRoom = false;       // a room is being created (a double click still makes one)
  let removingSamples = false;  // the sample items are being deleted
  let flowOpen = false;         // the furniture delete dialog is open
  let roomScroll = 0;
  let pendingFocus = null;      // () => element|null, run after the next render
  let pendingReveal = null;     // () => element|null, scrolled into sight after the next render (a refusal)
  let draft = null;             // values being typed, previewed in the front view only
  let rerenderQueued = false;
  let savingTemplate = false;   // マイ家具に保存 in flight
  let partSel = { fid: null, key: 'main', role: 'main', side: null }; // the desk part 段と仕切り edits
  // 部屋の形 (design 2026-11-05 §7.8): the shape view of a room, what is picked in its figure, a corner being dragged,
  // a drawing under way, and the outlines sent to be saved, one after the other (the figure shows the last one until
  // the room has it).
  let shapeOpen = false;
  let shapeRoomId = null;
  let shapeSel = null;          // { kind: 'wall' | 'corner', id } or null
  let dragShape = null;         // { id, gesture, base, frame, outline }: a corner being dragged
  let sceneDrag = null;         // { roomId, room, base, frame, shape }: a handle of the room dragged in 3D (§1B)
  let handlesSent = null;       // what the scene was last told about the room's handles
  let drawing = null;           // { points, hover, frame, msg, closing }
  let pendingShape = null;      // the outline last sent, until the room has it (or it was refused or dropped)
  let shapeQueue = Promise.resolve();
  let shapeGen = 0;             // bumped to drop the saves still waiting (a shape from elsewhere, a refusal, やめる)
  let shapeSaves = 0;           // saves sent and not settled
  let ownShapes = [];           // keys of the outlines this page sent, oldest first
  let seenShape = null;         // the key of the room's outline at the last render
  let seenRoom = null;          // …and the room it was
  let shapeMsg = null;          // { key: 'wall:id' | 'corner:id', text }: a refusal shown on that panel
  let openSel = null;           // the id of the door or window picked in the picked wall's panel (design 2026-11-12)
  let openMsg = '';             // a refusal about the picked wall's doors and windows
  let openBusy = 0;             // adds and removals of them in flight
  let dropSel = null;           // the id of the 下がり天井 box picked in the shape view (design 2026-11-18)
  let shapeEdit = null;         // design 2026-11-15: { kind: 'push', id, from, width, d1, d2, len, seed } on the wall picked,
                                // or { kind: 'cut', id, c1, c2, seed } on the corner picked; shown, not saved, until この形にする
  let knobDrag = null;          // { key, gesture, base, start, frame }: one of its knobs being dragged
  let tplAsking = false;        // 今の形を「…」に置き換えますか？ is open
  let backCan = false;          // what device back was last told (ui.refreshHistory)
  // design 2026-11-19: what 編集モード edits now, 'furniture' (pick, add, move and size pieces) or 'room' (its shape,
  // ceiling, doors and windows, and the room's handles in 3D; the pieces are faint and cannot be picked there).
  let part = 'furniture';
  let showPieces = false;       // 家具を表示 in the shape view's figure (design 2026-11-20)
  try { if (win.localStorage.getItem(PART_KEY) === 'room') part = 'room'; } catch { /* blocked storage */ }
  let partSent = null;          // what the page was last told (onPart)
  let bigToast = null;          // { id, note, dismiss }: the last toast saying piece `id` sticks out (tooBigNote)

  // long: the toast stays until it can be read (ui.js TOAST_READ), for tooBigNote. → dismiss() or null.
  const toast = (message, kind = 'info', long = false) => {
    try {
      return ui.toast(message, { kind, long });
    } catch (err) {
      console.error('[editor] toast failed', err);
      return null;
    }
  };
  const report = (err) => {
    if (!err?.code) console.error('[editor]', err);
    toast(err?.message || T.generic, 'error');
  };
  // Settles an action promise: a success message (string or fn(result)) becomes a toast, errors a red one.
  const run = (promise, success) => Promise.resolve(promise).then((value) => {
    const text = typeof success === 'function' ? success(value) : success;
    if (text) toast(text, 'success');
    return value;
  }, (err) => {
    report(err);
    return undefined;
  });

  const findF = (id) => (id && S ? S.furniture.find((f) => f.id === id) ?? null : null);
  const selectedF = () => {
    const id = S?.selection.furnitureId;
    return id ? S.roomFurniture.find((f) => f.id === id) ?? null : null;
  };
  const modalOpen = () => !!appEl?.hasAttribute('data-modal');
  const canEdit = () => !!S && S.canWrite && !S.revoked;
  const nameOf = (f) => model.furnitureName(f);
  // All furniture by id, for what rests on what (rebuilt when the list changes).
  const byId = () => {
    if (byId.src !== S.furniture) {
      byId.src = S.furniture;
      byId.map = new Map(S.furniture.map((f) => [f.id, f]));
    }
    return byId.map;
  };
  const titleOf = (f) => model.furnitureTitle(f, byId()); // "小物ケース（タンスの上）" in lists
  const typeLabel = (f) => model.PRESETS[f?.type]?.label ?? '家具';
  const kindLabel = (k) => (k === 'void' ? 'なし（収納なし）' : model.CELL_KINDS[k]?.label ?? k);
  const reduceMotion = () => !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const reveal = (node) => node?.scrollIntoView?.({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  // Scrolls the editor the least way to put node in sight: inside its box and above the bottom of the screen, which a
  // phone's sheet that is not fully open reaches below (reveal stops at the box).
  const inSight = (node) => {
    const r = node.getBoundingClientRect(), box = root.getBoundingClientRect();
    const top = box.top + 8, bottom = Math.min(box.bottom, win.innerHeight) - 16;
    const by = r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : Math.min(0, r.top - top);
    if (by) root.scrollBy({ top: by, behavior: reduceMotion() ? 'auto' : 'smooth' });
  };
  const touchFirst = () => !!win.matchMedia?.('(pointer: coarse)').matches;
  const presetsIn = (cat) => model.PRESET_KEYS.filter((k) => model.PRESETS[k].category === cat);
  // One model.createFurniture(key) per preset for pictures and front views: the same ids every time, so the 3D view's
  // picture cache recognises it.
  const presetPieces = new Map();
  const presetPiece = (key) => {
    if (!presetPieces.has(key)) presetPieces.set(key, model.createFurniture(key));
    return presetPieces.get(key);
  };
  // 引き出し3・棚2: what a piece holds, by kind (a マイ家具 card's note).
  const holdsText = (f) => {
    const n = {};
    for (const c of model.storageCells(f)) n[c.kind] = (n[c.kind] ?? 0) + 1;
    return Object.keys(model.CELL_KINDS).filter((k) => n[k]).map((k) => `${model.CELL_KINDS[k].label}${n[k]}`).join('・');
  };

  // ----------------------------------------------------------------------------------------- shell

  const kicker = h('p', { class: 'ed-kicker' }, ic('edit', 16), h('span', { text: T.kicker }));
  const backText = h('span', { class: 'ed-back-text' });
  const backBtn = h('button', { type: 'button', class: 'ed-back', hidden: true }, ic('back', 18), backText);
  const camIcon = h('span', { class: 'ed-ic', 'aria-hidden': 'true' });
  const camText = h('span');
  const camBtn = h('button', { type: 'button', class: 'ed-cam', 'data-act': 'camera' }, camIcon, camText);
  const top = h('div', { class: 'ed-top' }, kicker, backBtn, camBtn);
  const msgView = h('div', { class: 'ed-view ed-msgview', hidden: true });
  const roomView = createRoomView();
  const furnView = createFurnitureView();
  const shapeView = createShapeView();
  const catalog = createCatalog();
  const shell = h('div', { class: 'ed', 'data-view': '' }, top, msgView, roomView.root, shapeView.root, furnView.root);
  root.append(shell);

  backBtn.addEventListener('click', () => (view === 'shape' ? closeShape() : deselect()));
  camBtn.addEventListener('click', () => actions.setCameraPreset(S?.cameraPreset === 'top' ? 'perspective' : 'top'));

  // ←, Esc and device back from a piece: a box on or in another piece goes back to that piece, the focus on its row in
  // この中の箱 (design 2026-11-05 §7.9); any other piece to the room view.
  function deselect() {
    const f = selectedF();
    if (f && model.supportOf(f, byId())) {
      pendingFocus = () => furnView.boxRow(f.id);
      actions.back();
      return;
    }
    if (f && root.contains(doc.activeElement)) pendingFocus = () => roomView.rowFor(f.id) ?? roomView.firstFocusable();
    actions.selectFurniture(null);
  }

  function renderTop(state) {
    const inFurniture = view === 'furniture';
    const back = inFurniture || view === 'shape';
    show(kicker, !back);
    show(backBtn, back);
    if (back) {
      const f = inFurniture ? selectedF() : null;
      const support = f ? model.supportOf(f, byId()) : null;
      const name = support ? nameOf(support) : state.room?.name || '部屋';
      setText(backText, name);
      setAttr(backBtn, 'aria-label', `${name}に戻る`);
    }
    const isTop = state.cameraPreset === 'top';
    if (camBtn.__top !== isTop) {
      camBtn.__top = isTop;
      camIcon.innerHTML = isTop ? icon('cube', 18) : PLAN_ICON;
      setText(camText, isTop ? T.angledView : T.topView);
    }
    show(camBtn, view === 'room' || view === 'furniture' || view === 'shape');
  }

  // --------------------------------------------------------------------------------- message view

  function renderMessage(state) {
    let key = 'loading';
    if (state.loadError) key = 'error';
    else if (state.ready && !canEdit()) key = 'readonly';
    else if (state.ready && !state.room) key = 'noroom';
    if (msgView.__key !== key) {
      msgView.__key = key;
      msgView.__make = null;
      fillMessage(state, key);
    }
    if (msgView.__make) msgView.__make.disabled = addingRoom;
  }

  function fillMessage(state, key) {
    if (key === 'loading') {
      msgView.replaceChildren(h('p', { class: 'ed-loading' }, h('span', { class: 'ed-spinner', 'aria-hidden': 'true' }), T.loading));
    } else if (key === 'error') {
      msgView.replaceChildren(h('p', { class: 'ed-empty', text: state.loadError || T.loadError }));
    } else if (key === 'readonly') {
      msgView.replaceChildren(h('p', { class: 'ed-empty' }, ic('lock', 18), h('span', { text: T.readOnly })));
    } else {
      const make = btn('ed-btn-primary', 'plus', T.makeRoom);
      make.addEventListener('click', (e) => { if (e.detail < 2) addRoom('部屋を作りました'); });
      msgView.__make = make;
      msgView.replaceChildren(h('div', { class: 'ed-emptybox' },
        h('span', { class: 'ed-emptybox-tape', 'aria-hidden': 'true' }),
        h('p', { class: 'ed-emptybox-title', text: T.noRoomTitle }),
        h('p', { class: 'ed-emptybox-text', text: T.noRoomText }), make));
    }
  }

  // ------------------------------------------------------------------------------------ room view

  function createRoomView() {
    const title = createTitle(T.pickRoom, (id) => actions.switchRoom(id));
    const subDims = h('span', { class: 'mono' });
    const subCount = h('span');
    const sub = h('p', { class: 'ed-sub' }, subDims, h('span', { class: 'ed-sub-sep', 'aria-hidden': 'true', text: '·' }), subCount);
    const head = h('header', { class: 'ed-head' }, title.root, sub);

    const sampleText = h('p', { class: 'ed-note-text' });
    const sampleBtn = btn('ed-btn-secondary ed-btn-sm', 'trash', T.sampleRemove, { 'data-act': 'remove-samples' });
    const sample = h('div', { class: 'ed-note', hidden: true }, ic('info', 18), h('div', { class: 'ed-note-body' }, sampleText, sampleBtn));
    sampleBtn.addEventListener('click', () => removeSamples());

    const hint = h('p', { class: 'ed-hint' }, ic('tap', 18), h('span', { text: T.roomHint }));
    const roomHint = h('p', { class: 'ed-hint' }, ic('info', 18), h('span', { text: T.roomPartHint }));
    const partSeg = createSeg(T.editPart, [['furniture', T.partFurniture], ['room', T.partRoom]], (v) => setPart(v));
    partSeg.group.classList.add('ed-part');
    partSeg.group.dataset.act = 'edit-part';

    // 家具を追加 (SPEC §13.6): a button per catalog section, drawn with a typical piece of it — the kinds, then under
    // 家じゅうの収納 the places (design 2026-11-06 §2.2) — then すべての家具を見る and マイ家具; each opens the catalog there.
    const cats = h('div', { class: 'ed-cats' });
    const places = h('div', { class: 'ed-cats ed-cats-places' });
    for (const c of model.CATEGORIES) {
      const keys = presetsIn(c.key);
      const typical = keys.includes(TYPICAL[c.key]) ? TYPICAL[c.key] : keys[0];
      (c.place ? places : cats).append(h('button', { type: 'button', class: 'ed-catbtn', 'data-catalog': c.key, 'aria-label': `${c.label}（${keys.length}種類）を見る` },
        h('span', { class: 'ed-catbtn-mini' }, typical ? miniFront(model, presetPiece(typical)) : null),
        h('span', { class: 'ed-catbtn-label', text: c.label }),
        h('span', { class: 'ed-catbtn-n', text: `${keys.length}種類` })));
    }
    const allBtn = btn('ed-btn-secondary', 'grid', T.allFurniture, { 'data-catalog': 'all' });
    const mineCount = h('span', { class: 'ed-count mono' });
    const mineBtn = btn('ed-btn-secondary', 'bookmark', T.mine, { 'data-catalog': 'mine' });
    mineBtn.append(mineCount);
    const placesHead = h('h4', { class: 'ed-sec-title ed-cats-head', text: T.addPlaces });
    const adder = section(T.addFurniture, h('p', { class: 'ed-lead', text: T.addLead }), cats,
      ...(places.childElementCount ? [placesHead, places] : []),
      h('div', { class: 'ed-addmore' }, allBtn, mineBtn));
    adder.addEventListener('click', (e) => {
      const b = e.target.closest('[data-catalog]');
      if (b && !b.disabled) catalog.open(b.dataset.catalog);
    });

    const listCount = h('span', { class: 'ed-sec-count' });
    const list = h('ul', { class: 'ed-flist' });
    const empty = h('p', { class: 'ed-empty', text: T.noFurniture, hidden: true });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fid]');
      if (b) actions.selectFurniture(b.dataset.fid);
    });

    const nameField = createField({ label: T.roomName, maxLength: L.nameMax, onCommit: (raw) => commitRoom({ name: raw }) });
    const dimField = (label, key) => {
      const field = createField({ label, unit: 'cm', number: true, onCommit: (raw) => commitRoom({ [key]: parseCm(raw) }, field) });
      return field;
    };
    const wField = dimField('横幅', 'width');
    const dField = dimField('奥行き', 'depth');
    const hField = dimField('天井の高さ', 'height');
    const floorSel = createSelect({ label: T.floor, onChange: (v) => commitRoomFloor(v) });
    setOptions(floorSel.select, Object.entries(model.FLOORS).map(([value, label]) => ({ value, label })));
    const addRoomBtn = btn('ed-btn-secondary', 'plus', T.addRoom, { 'data-act': 'add-room' });
    const delRoomBtn = btn('ed-btn-quiet ed-btn-danger-text', 'trash', T.deleteRoom, { 'data-act': 'delete-room' });
    addRoomBtn.addEventListener('click', (e) => { if (e.detail < 2) addRoom(); }); // a double click makes one room
    delRoomBtn.addEventListener('click', () => deleteRoom());
    // A room with a shape takes its size from the shape: the text in place of the 横幅 and 奥行き fields.
    const roomSize = h('p', { class: 'ed-roomsize', hidden: true });
    const settings = section(T.roomSettings,
      nameField.root,
      roomSize,
      h('div', { class: 'ed-grid3' }, wField.root, dField.root, hField.root),
      floorSel.root,
      h('div', { class: 'ed-actions' }, addRoomBtn, delRoomBtn));

    // 部屋の形: a small picture of the outline and the pieces on its floor, the shape in words, and 形を直す.
    const shapePic = h('span', { class: 'ed-shape-pic' });
    const shapeLine = h('p', { class: 'ed-shape-line' });
    const openLine = h('p', { class: 'ed-shape-openings', hidden: true }); // ドア1・窓2
    const editShape = btn('ed-btn-secondary', null, T.editShape, { 'data-act': 'edit-shape' });
    editShape.prepend(h('span', { class: 'ed-ic', 'aria-hidden': 'true', html: PLAN_ICON }));
    editShape.addEventListener('click', () => openShape());
    const shapeSec = section(T.shape, h('div', { class: 'ed-shape-card' }, shapePic,
      h('div', { class: 'ed-shape-info' }, shapeLine, openLine, editShape)));
    shapeSec.classList.add('ed-shape-sec');

    const listSec = section([T.furnitureList, listCount], list, empty);
    const undoBar = createUndoBar();
    const rootEl = h('div', { class: 'ed-view ed-roomview', hidden: true }, head, partSeg.group, undoBar.root, sample, hint, roomHint,
      adder,
      listSec,
      shapeSec,
      settings);
    const furnitureEls = [hint, adder, listSec];
    const roomEls = [undoBar.root, roomHint, shapeSec, settings];

    function createRow() {
      const mini = h('span', { class: 'ed-frow-mini' });
      const name = h('span', { class: 'ed-frow-name' });
      const dims = h('span', { class: 'ed-frow-dims mono' });
      const count = h('span', { class: 'ed-frow-count' });
      const b = h('button', { type: 'button', class: 'ed-frow' },
        mini, h('span', { class: 'ed-frow-text' }, name, dims), count, ic('chevron', 18, 'ed-ic ed-frow-chev'));
      return Object.assign(h('li', null, b), { __b: b, __mini: mini, __name: name, __dims: dims, __count: count });
    }

    function updateRow(li, f, state) {
      const n = state.itemCounts[f.id]?._total ?? 0;
      const selected = state.selection.furnitureId === f.id;
      const title = titleOf(f);
      if (!changed(li, [f, n, selected, title])) return;
      li.__b.dataset.fid = f.id;
      li.__mini.replaceChildren(miniFront(model, f));
      setText(li.__name, title);
      setText(li.__dims, model.formatDims(f));
      setText(li.__count, `${n}個`);
      li.__count.classList.toggle('is-zero', n === 0);
      setAttr(li.__b, 'aria-current', selected ? 'true' : null);
      setAttr(li.__b, 'aria-label', `${title}、${model.formatDims(f)}、物${n}個`);
    }

    let shownRoomId = null;
    return {
      root: rootEl,
      rowFor: (fid) => list.querySelector(`[data-fid="${CSS.escape(fid)}"]`),
      firstFocusable: () => cats.querySelector('button'),
      editShape,
      undoBar,
      focusName: () => nameField.input.focus(),
      update(state) {
        const room = state.room;
        const rooms = model.sortRooms(state.rooms);
        undoBar.update(state);
        if (rootEl.dataset.part !== part) {
          rootEl.dataset.part = part;
          partSeg.set(part);
          for (const n of furnitureEls) show(n, part === 'furniture');
          for (const n of roomEls) show(n, part === 'room');
        }
        if (changed(head, [room, state.rooms, state.roomFurniture.length, epoch])) {
          title.set(room.name, rooms.map((r) => ({ value: r.id, label: r.name })), room.id);
          setText(subDims, model.formatDims(room));
          setText(subCount, `家具 ${state.roomFurniture.length}`);
        }
        if (changed(sample, [state.items, removingSamples, part])) {
          const n = state.items.filter((i) => i.sample === true).length;
          show(sample, n > 0 && part === 'furniture');
          setText(sampleText, removingSamples
            ? `サンプルの物を削除しています…（残り${n}個）`
            : `サンプルの物が${n}個入っています。自分の物を登録する前に、まとめて削除できます。`);
          sampleBtn.disabled = removingSamples;
          setText(sampleBtn.lastChild, removingSamples ? '削除しています…' : T.sampleRemove);
        }
        addRoomBtn.disabled = addingRoom;
        const mine = state.templates?.length ?? 0;
        setText(mineCount, String(mine));
        mineCount.classList.toggle('is-zero', mine === 0);
        setAttr(mineBtn, 'aria-label', `${T.mine}（${mine}個）を見る`);
        if (changed(list, [state.roomFurniture, state.itemCounts, state.selection.furnitureId])) {
          setText(listCount, String(state.roomFurniture.length));
          show(list, state.roomFurniture.length > 0);
          show(empty, state.roomFurniture.length === 0);
          // What rests on a piece is listed right after it.
          syncKeyed(list, model.orderBySupport(state.roomFurniture, byId()), (f) => f.id, createRow, (li, f) => updateRow(li, f, state));
        }
        if (changed(shapeSec, [room, state.roomFurniture])) {
          shapePic.replaceChildren(miniPlan(doc, model.roomOutline(room), floorFootprints(state)));
          setText(shapeLine, shapeWords(room));
          const doors = model.openingSummary(room);
          setText(openLine, doors);
          show(openLine, !!doors);
        }
        if (changed(settings, [room, state.rooms, epoch])) {
          const force = room.id !== shownRoomId;
          const shaped = model.isShaped(room);
          shownRoomId = room.id;
          nameField.sync(room.name, { force });
          wField.sync(model.formatCm(room.width), { force });
          dField.sync(model.formatCm(room.depth), { force });
          hField.sync(model.formatCm(room.height), { force });
          show(roomSize, shaped);
          show(wField.root, !shaped);
          show(dField.root, !shaped);
          if (shaped) setText(roomSize, `全体 ${sizeWords(model.roomOutline(room))}`);
          setValue(floorSel.select, model.FLOORS[room.floor] ? room.floor : 'oak');
          show(delRoomBtn, state.rooms.length > 1);
        }
      },
    };
  }

  function commitRoom(patch, field) {
    const room = S?.room;
    if (!room) return T.generic;
    // A room with a shape has no 横幅 or 奥行き field (its size is the shape's, 形を直す): nothing of the kind is sent.
    const shaped = model.isShaped(room);
    if (shaped && ('width' in patch || 'depth' in patch)) {
      rerender();
      return undefined;
    }
    const next = { ...room, ...patch };
    const before = new Set(model.validateRoom(room));
    const errors = model.validateRoom(next).filter((e) => !before.has(e));
    if (errors.length) return errors[0];
    const pieces = S.furniture.filter((f) => f.roomId === room.id);
    // A room smaller than a piece in it is refused (a typo must not push everything through the walls).
    const min = model.minRoomSize(pieces);
    if (next.width < min.width && next.width < room.width) {
      return `「${nameOf(min.wide)}」が入らなくなります。横幅は${model.formatCm(min.width)}cm以上にしてください`;
    }
    if (next.depth < min.depth && next.depth < room.depth) {
      return `「${nameOf(min.deep)}」が入らなくなります。奥行きは${model.formatCm(min.depth)}cm以上にしてください`;
    }
    const moving = shaped ? [] : pieces.filter((f) => {
      const p = model.clampToRoom(f, next, f.x, f.z);
      return p.x !== f.x || p.z !== f.z;
    });
    if (moving.length) shrinkRoom(room, patch, moving);
    else run(actions.updateRoom(room.id, patch)).finally(rerender);
    const tallest = pieces.reduce((t, f) => (Number(f.height) > Number(t?.height ?? 0) ? f : t), null);
    const notes = [];
    if ('height' in patch && tallest && next.height < tallest.height) {
      notes.push(`天井が「${nameOf(tallest)}」（高さ${model.formatCm(tallest.height)}cm）より低くなっています`);
    }
    // Doors and windows the new ceiling cuts or hides (design 2026-11-12): said here, nothing is taken away.
    const under = 'height' in patch ? model.openingsUnder(room, next.height) : null;
    if (under?.cut) notes.push(T.openingsCut);
    if (under?.hidden) notes.push(T.openingsHidden(under.hidden));
    if (notes.length) queueMicrotask(() => field?.setNote(notes.join(' ')));
    return undefined;
  }

  // Walls that would cut through furniture: say which pieces will move, and move them only on a yes.
  async function shrinkRoom(room, patch, moving) {
    const key = 'width' in patch ? 'width' : 'depth';
    const size = `${model.formatCm(patch[key])}cm`;
    const names = moving.slice(0, 3).map((f) => `「${nameOf(f)}」`).join('');
    const ok = await ui.confirm({
      title: `部屋の${key === 'width' ? '横幅' : '奥行き'}を${size}にしますか？`,
      body: `${names}${moving.length > 3 ? `など${moving.length}個の家具` : ''}が新しい壁からはみ出すため、部屋の内側へ動かします。`,
      confirmLabel: `${size}にする`,
    });
    if (ok) await run(actions.updateRoom(room.id, patch));
    rerender(); // on やめる the field shows the stored size again
  }

  function commitRoomFloor(floor) {
    const room = S?.room;
    if (room) run(actions.updateRoom(room.id, { floor })).finally(rerender);
  }

  async function addRoom(done = '部屋を追加しました') {
    if (addingRoom) return;
    addingRoom = true;
    rerender();
    let id;
    try {
      id = await run(actions.addRoom(), done);
    } finally {
      addingRoom = false;
    }
    if (!id) {
      rerender();
      return;
    }
    roomScroll = 0;
    root.scrollTop = 0;
    // Ready to type the new room's name (on a phone the keyboard would hide the room, so not there).
    if (S?.layout === 'desktop') {
      pendingFocus = () => {
        roomView.focusName();
        return null;
      };
    }
    rerender();
  }

  async function deleteRoom() {
    const room = S?.room;
    if (!room || S.rooms.length <= 1) return;
    const byId = new Map(S.furniture.map((f) => [f.id, f]));
    const pieces = S.furniture.filter((f) => f.roomId === room.id).length;
    const things = S.items.filter((i) => model.effectiveRoomId(i, byId) === room.id).length;
    const parts = [];
    if (pieces) parts.push(`家具${pieces}個`);
    if (things) parts.push(`しまってある物${things}個`);
    const ok = await ui.confirm({
      title: `「${room.name}」を削除しますか？`,
      body: parts.length
        ? `この部屋の${parts.join('と、')}もすべて削除されます。元に戻せません。`
        : 'この部屋を削除します。元に戻せません。',
      confirmLabel: '削除する',
      danger: true,
    });
    if (ok) await run(actions.deleteRoom(room.id), '部屋を削除しました');
  }

  async function removeSamples() {
    const n = S?.items.filter((i) => i.sample === true).length ?? 0;
    if (!n || removingSamples) return;
    const ok = await ui.confirm({
      title: 'サンプルの物をまとめて削除しますか？',
      body: `サンプルとして入っている${n}個の物を削除します。家具と部屋はそのまま残ります。`,
      confirmLabel: '削除する',
      danger: true,
    });
    if (!ok || removingSamples) return;
    removingSamples = true;
    rerender();
    try {
      await run(actions.removeSampleItems(), (count) => `サンプルの物を${count ?? n}個削除しました`);
    } finally {
      removingSamples = false;
      rerender();
    }
  }

  // From 家具を追加 (type: a preset key or { template: id }, マイ家具), from この上に置く with `onto`, the piece to
  // put it on, or from この中に置く with `onto` and `cell`, the compartment of it to put it in. Resolves true once the
  // piece stands in the room, selected.
  async function addFurniture(type, onto = null, cell = null) {
    busy += 1;
    rerender();
    try {
      const where = cell ? { onto: onto.id, cell: cell.id } : { onto: onto?.id };
      const id = await (onto ? actions.addFurniture(type, where) : actions.addFurniture(type));
      const f = findF(id);
      const asked = typeof type === 'string' ? model.PRESETS[type]?.label : S?.templates.find((t) => t.id === type?.template)?.name;
      const name = f ? nameOf(f) : asked ?? '家具';
      const support = (f && model.supportOf(f, byId())) || onto;
      const home = (f && model.cellOf(f, byId())) || cell;
      const big = support ? '' : tooBigNote(f);
      const crowded = support ? '' : crowdedNote(f);
      const text = home ? `「${name}」を「${nameOf(support)}」の「${home.label}」に追加しました`
        : support ? `「${name}」を「${nameOf(support)}」の上に追加しました` : `「${name}」を追加しました${big}${crowded}`;
      const dismiss = toast(text, big || crowded ? 'info' : 'success', !!big);
      if (big) bigToast = { id: f.id, note: big, dismiss };
      return true;
    } catch (err) {
      report(err);
      return false;
    } finally {
      busy -= 1;
      rerender();
    }
  }

  // A new piece that found no free floor is put where it overlaps; say so (the 3D view tints it red).
  // A box on a piece's top is no overlap (model.conflicts).
  function crowdedNote(f) {
    const crowded = !!f && S.furniture.some((o) => o.roomId === f.roomId && model.conflicts(f, o, byId()));
    return crowded ? '。空いている場所がないため、ほかの家具と重ねて置いています' : '';
  }

  // A new piece (an add or a 複製) bigger than its room stands across it (model.findFreeSpot's spots go through
  // clampToRoom, which centres it on the side it is too big for) and sticks out through the walls; say so, with the
  // room's size as a size change that does not fit is refused (SPEC §9). The piece itself is kept. When one quarter
  // turn (向き's ±90°) fits it, the note says that rather than blame its size: a bed in a 180 × 270 room, a
  // システムキッチン in a 240 × 300 kitchen. A toast with this note is a long one (ui.js TOAST_READ).
  // In a room with a shape (not a plain rectangle) the note names この部屋の形 in place of the size (SPEC §18).
  function tooBigNote(f) {
    const room = f && S.rooms.find((r) => r.id === f.roomId);
    // (fitsAt first: where it stands inside the room it does not stick out, whatever fitsRoom's own search finds)
    if (!room || model.fitsAt(f, room) || model.fitsRoom(f, room)) return '';
    // A room with a shape has no one width and depth to hold against the piece (the size fields' T.sizeShaped rule).
    const size = model.isRectRoom(room) ? `部屋（横幅${model.formatCm(room.width)}cm・奥行き${model.formatCm(room.depth)}cm）` : 'この部屋の形';
    const turned = { ...f, rotation: model.normalizeDeg((Number(f.rotation) || 0) + 90) };
    return model.fitsRoom(turned, room) ? `。この向きでは${size}に収まらないため、壁からはみ出しています。90°回すと収まります`
      : `。${size}に収まらない大きさのため、壁からはみ出しています`;
  }

  // The toast with that note goes once the note no longer holds: the piece turned or resized so that it fits (or so
  // that its note would read otherwise), its room made bigger, the piece deleted.
  function settleBigToast() {
    if (!bigToast) return;
    const f = findF(bigToast.id);
    if (f && tooBigNote(f) === bigToast.note) return;
    bigToast.dismiss?.();
    bigToast = null;
  }

  // ------------------------------------------------------------------------------- 部屋の形 (shape)

  // 横幅360cm・奥行き270cm: the size of an outline's bounds.
  function sizeWords(outline) {
    const b = model.outlineBounds(outline);
    return `横幅${model.formatCm(b.x1 - b.x0)}cm・奥行き${model.formatCm(b.z1 - b.z0)}cm`;
  }

  // 6つ, 12個, 0個: a number of corners (つ from 1 to 9, 個 from 10 and for none).
  const cornerCount = (n) => `${n}${n >= 10 || !n ? '個' : 'つ'}`;

  // The room's shape in words (design 2026-11-05 §7.8): 長方形 for a rectangle along the axes, else its corners.
  function shapeWords(room) {
    const outline = model.roomOutline(room);
    return model.isRectRoom(room) ? `長方形 · ${sizeWords(outline)}` : `角が${cornerCount(outline.length)}の形 · 全体 ${sizeWords(outline)}`;
  }

  // The footprints of the room's pieces resting on nothing (on the floor, on a wall, lifted), for the figures.
  function floorFootprints(state) {
    return state.roomFurniture.filter((f) => !model.supportOf(f, byId())).map((f) => model.footprintCorners(f));
  }

  const round6 = (v) => Math.round(Number(v) * 1e6) / 1e6 + 0;
  const outlineKey = (outline) => JSON.stringify((outline ?? []).map((c) => [c.id, round6(c.x), round6(c.z)]));
  const sameSel = (a, b) => (a?.kind ?? null) === (b?.kind ?? null) && (a?.id ?? null) === (b?.id ?? null);
  // What the shape view shows and the next edit starts from: the corner being dragged, else the last outline sent that
  // the room does not have yet, else the room's own (a room without one: its rectangle, ids back, right, front, left).
  const shapeShown = () => dragShape?.outline ?? sceneDrag?.shape ?? pendingShape ?? (S?.room ? model.roomOutline(S.room) : []);
  const shapeTooSmall = (f) => `「${nameOf(f)}」が入らなくなるため、部屋をこの形にはできません。`;
  // The focus is somewhere the shape view may take it from (in the view, on its ←, or nowhere).
  const focusInShape = () => {
    const a = doc.activeElement;
    return !a || onBody(a) || a === backBtn || shapeView.root.contains(a);
  };

  // 戻す・やり直す (design 2026-11-20): the room's last edits (shape, sizes, ceiling, corners, doors and windows), one
  // bar in the room part of the room view and one in the shape view. Off while there is nothing to take back or to
  // redo, while drawing, and on a page that cannot write.
  function createUndoBar() {
    const undoBtn = btn('ed-btn-secondary ed-btn-sm', 'undo', T.undo, { 'data-act': 'undo' });
    const redoBtn = btn('ed-btn-secondary ed-btn-sm', 'redo', T.redo, { 'data-act': 'redo' });
    const root = h('div', { class: 'ed-undo', role: 'group', 'aria-label': T.undoBar }, undoBtn, redoBtn);
    let busy = false;
    const step = (back) => {
      const room = S?.room;
      const n = back ? S?.roomHistory?.undo : S?.roomHistory?.redo;
      if (!room || busy || !n || !canEdit() || drawing) return;
      busy = true;
      // what is half done in the shape view (a push or a cut shown, a press on the figure) is dropped first; a number
      // typed in a field was saved as the button took the focus, so that is the step taken back
      if (view === 'shape') dropShapeWork();
      // a door's or window's ← → steps still waiting are saved first, so 戻す takes them back (and they never land
      // after it, over the room it wrote back)
      flushSize();
      const waiting = flushOpening();
      run(Promise.resolve(waiting).then(() => (back ? actions.undoRoom(room.id) : actions.redoRoom(room.id))))
        .finally(() => { busy = false; rerender(); });
    };
    undoBtn.addEventListener('click', () => step(true));
    redoBtn.addEventListener('click', () => step(false));
    return {
      root,
      step,
      update(state) {
        const h = state.roomHistory ?? { undo: 0, redo: 0 };
        const off = !canEdit() || !!drawing;
        setOff(undoBtn, off || !h.undo);
        setOff(redoBtn, off || !h.redo);
      },
    };
  }

  // The shape view (design 2026-11-05 §7.8): the figure from above, the panel of the wall or corner picked in it,
  // ひな形から作る and 自由に描く; while drawing, the drawing's own bar in place of the panels and both sections.
  function createShapeView() {
    const sub = h('p', { class: 'ed-sub' });
    const head = h('header', { class: 'ed-head' }, h('h2', { class: 'ed-title', text: T.shape }), sub);
    const lead = h('p', { class: 'ed-lead ed-shape-lead', text: T.shapeLead });
    const plan = createPlan({ doc, label: T.planLabel, front: T.planFront, words: { big: T.planBig, small: T.planSmall, fit: T.planFit } });
    // 家具を表示 (design 2026-11-20): the pieces on the floor are left out of the figure unless asked for
    const piecesBtn = btn('ed-btn-secondary ed-btn-sm ed-plan-pieces-btn', null, T.planPieces, { 'data-act': 'plan-pieces', 'aria-pressed': 'false' });
    piecesBtn.addEventListener('click', () => {
      showPieces = !showPieces;
      setAttr(piecesBtn, 'aria-pressed', String(showPieces));
      rerender();
    });
    plan.tools.prepend(piecesBtn);
    plan.on('select', onShapeSelect);
    plan.on('drag', onShapeDrag);
    plan.on('drop', onShapeDrop);
    plan.on('dragcancel', onShapeDragCancel);
    plan.on('drawpoint', onDrawPoint);
    plan.on('drawclose', () => closeDrawing());
    plan.on('hover', onDrawHover);
    plan.on('knobstart', onKnobStart);
    plan.on('knob', onKnob);
    plan.on('knobdrop', onKnobDrop);

    // While drawing: what to do, how many corners so far, ひとつ戻す and やめる, and why a corner was not taken.
    const drawCount = h('p', { class: 'ed-shape-count' });
    const drawUndo = btn('ed-btn-secondary', 'back', T.drawUndo, { 'data-act': 'draw-undo' });
    const drawStop = btn('ed-btn-secondary', 'close', T.drawStop, { 'data-act': 'draw-stop' });
    const drawMsg = h('p', { class: 'ed-msg ed-shape-drawmsg', role: 'alert', hidden: true });
    drawUndo.addEventListener('click', () => { if (!isOff(drawUndo)) undoDrawPoint(); });
    drawStop.addEventListener('click', () => stopDrawing());
    const drawBar = h('div', { class: 'ed-shape-drawing', hidden: true },
      h('p', { class: 'ed-hint' }, ic('tap', 18), h('span', { text: T.drawing })),
      h('div', { class: 'ed-shape-drawrow' }, drawCount, h('div', { class: 'ed-actions' }, drawUndo, drawStop)), drawMsg);

    // 壁k: its length and 角を足す; 角k: its inside angle and この角を消す. A refusal shows on the panel or its field.
    const wallTitle = h('h3', { class: 'ed-sec-title' });
    const lenField = createField({ label: T.wallLength, unit: 'cm', number: true, onCommit: (raw) => commitWallLength(raw, lenField) });
    // 辺の長さ (design 2026-11-20): typed in the figure where the wall's length is; an error stays by the field there
    plan.on('length', (wallId, raw, fail) => {
      if (shapeSel?.kind !== 'wall' || shapeSel.id !== wallId) return;
      const err = commitWallLength(raw, lenField);
      if (typeof err === 'string' && err) fail(err);
    });
    const addCornerBtn = btn('ed-btn-secondary', 'plus', T.addCorner, { 'data-act': 'add-corner' });
    addCornerBtn.addEventListener('click', () => addShapeCorner());
    const wallMsg = h('p', { class: 'ed-msg ed-shape-msg', role: 'alert', hidden: true });
    // ドア・窓 (design 2026-11-12): the wall's doors and windows from its left end (seen from inside the room), each a
    // button that opens its fields under the list; a refusal under the fields; the five kinds to add.
    const openList = h('ul', { class: 'ed-open-list' });
    const openNone = h('p', { class: 'ed-shape-help ed-open-none', text: T.openingsNone });
    const openTitle = h('h4', { class: 'ed-open-name' });
    const offField = createField({ label: T.openingOffset, unit: 'cm', number: true, onCommit: (raw) => commitOpening('offset', raw, offField) });
    const widField = createField({ label: T.openingWidth, unit: 'cm', number: true, onCommit: (raw) => commitOpening('width', raw, widField) });
    const heiField = createField({ label: T.openingHeight, unit: 'cm', number: true, onCommit: (raw) => commitOpening('height', raw, heiField) });
    const sillField = createField({ label: T.openingSill, unit: 'cm', number: true, onCommit: (raw) => commitOpening('sill', raw, sillField) });
    const swingSeg = createSeg(T.openingSwing, [['in', '内開き'], ['out', '外開き']], (v) => setOpening({ swing: v }));
    const hingeSeg = createSeg(T.openingHinge, [['left', '左'], ['right', '右']], (v) => setOpening({ hinge: v }));
    // (design 2026-11-15) the kind among its group's, and a window's way of opening; the two segs' words by kind
    const kindSel = createSelect({ label: T.doorKind, onChange: (v) => setOpening({ kind: v }) });
    kindSel.root.classList.add('ed-open-kind');
    const openSeg = createSeg(T.windowOpen, Object.entries(model.WINDOW_OPENS), (v) => setOpening({ open: v }));
    const segWords = (seg, label, words) => {
      setText(seg.root.firstChild, label);
      setAttr(seg.group, 'aria-label', label);
      Array.from(seg.group.children).forEach((b, i) => setText(b, words[i]));
    };
    const removeOpenBtn = btn('ed-btn-secondary ed-btn-sm ed-btn-danger-text', 'trash', T.removeDoor, { 'data-act': 'remove-opening' });
    removeOpenBtn.addEventListener('click', () => removeOpening());
    // 動かす (design 2026-11-18 §2): 1 cm a press along the wall (← →), a window also up and down (↑ ↓), held: on
    const moveBtns = [['offset', -1, T.moveLeft, 'ed-rot-l'], ['offset', 1, T.moveRight, 'ed-rot-r'], ['sill', 1, T.moveUp, ''], ['sill', -1, T.moveDown, 'ed-rot-d']]
      .map(([key, delta, label, rot]) => {
        const b = h('button', { type: 'button', class: `ed-step ed-move-step ${rot}`.trim(), 'data-open-step': `${key}:${delta}`, 'aria-label': label, title: label, 'data-sheet-nodrag': '' }, ic('arrowUp', 18));
        holdRepeat(b, () => stepOpening(key, delta));
        return b;
      });
    const moveRow = h('div', { class: 'ed-field ed-open-move' }, h('span', { class: 'ed-label', 'aria-hidden': 'true', text: T.openingMove }),
      h('div', { class: 'ed-move-btns', role: 'group', 'aria-label': T.openingMove }, moveBtns),
      h('p', { class: 'ed-shape-help', text: T.openingMoveHelp }));
    const openEdit = h('div', { class: 'ed-open-edit', hidden: true }, openTitle, kindSel.root, moveRow,
      h('div', { class: 'ed-grid2' }, offField.root, widField.root, heiField.root, sillField.root),
      h('p', { class: 'ed-shape-help', text: T.openingHelp }), swingSeg.root, hingeSeg.root, openSeg.root,
      h('div', { class: 'ed-actions' }, removeOpenBtn));
    const openAdd = h('div', { class: 'ed-open-add', role: 'group', 'aria-label': T.openingAdd });
    for (const [kind, k] of Object.entries(model.OPENING_KINDS)) {
      openAdd.append(h('button', { type: 'button', class: 'ed-btn ed-btn-secondary ed-btn-sm', 'data-add-opening': kind }, ic('plus', 16), h('span', { text: k.label })));
    }
    openAdd.addEventListener('click', (e) => {
      const b = e.target.closest('[data-add-opening]');
      if (b && !isOff(b)) addOpening(b.dataset.addOpening);
    });
    openList.addEventListener('click', (e) => {
      const b = e.target.closest('[data-opening]');
      if (b) pickOpening(b.dataset.opening);
    });
    const openMsgEl = h('p', { class: 'ed-msg ed-shape-msg ed-open-msg', role: 'alert', hidden: true });
    const openSec = h('div', { class: 'ed-open' }, h('h4', { class: 'ed-open-title', text: T.openings }), openNone, openList, openEdit,
      openMsgEl, h('p', { class: 'ed-label ed-open-addlabel', 'aria-hidden': 'true', text: T.openingAdd }), openAdd);
    const createOpenRow = () => h('li', {}, h('button', { type: 'button', class: 'ed-open-row', 'aria-expanded': 'false' },
      h('span', { class: 'ed-open-rowname' }), h('span', { class: 'ed-open-rowsub' }), ic('chevronDown', 16, 'ed-ic ed-open-chev')));
    const updateOpenRow = (li, p) => {
      const b = li.firstChild;
      setAttr(b, 'data-opening', p.id);
      setAttr(b, 'aria-expanded', String(p.id === openSel));
      setText(b.children[0], model.openingWords(p));
      setText(b.children[1], `左から${model.formatCm(p.s0)}cm · 幅${model.formatCm(p.width)}cm`);
    };
    // 天井: 水平 or 斜め over this wall; when 斜め, 壁ぎわの高さ and 斜めの幅 with the angle; a wall whose line runs through
    // the room says why it cannot (design 2026-11-11 §1, §3).
    const ceilButtons = [['flat', T.ceilingFlat], ['slope', T.ceilingSloped]].map(([value, text]) =>
      h('button', { type: 'button', class: 'ed-seg-btn', 'data-ceiling': value, 'aria-pressed': 'false' }, text));
    const ceilSeg = h('div', { class: 'ed-seg', role: 'group', 'aria-label': T.ceiling }, ceilButtons);
    ceilSeg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ceiling]');
      if (b && b.getAttribute('aria-pressed') !== 'true' && !isOff(b) && e.detail < 2) pickCeiling(b.dataset.ceiling);
    });
    const lowField = createField({ label: T.slopeLow, unit: 'cm', number: true, onCommit: (raw) => commitSlope('low', raw, lowField) });
    const runField = createField({ label: T.slopeRun, unit: 'cm', number: true, onCommit: (raw) => commitSlope('run', raw, runField) });
    const slopeInfo = h('p', { class: 'ed-shape-help ed-shape-slopeinfo' });
    const slopeFields = h('div', { class: 'ed-shape-slopefields', hidden: true }, h('div', { class: 'ed-grid2' }, lowField.root, runField.root), slopeInfo);
    const ceilWhy = h('p', { class: 'ed-shape-help ed-shape-ceilwhy', id: uid('ceilwhy'), hidden: true });
    // この壁の高さ (design 2026-11-19): a flat wall made lower slopes the ceiling from it (a sloped one has 壁ぎわの高さ).
    const wallHField = createField({ label: T.wallHeight, unit: 'cm', number: true, onCommit: (raw) => commitWallHeight(raw, wallHField) });
    wallHField.root.dataset.part = 'wall-height';
    const wallHPart = h('div', { class: 'ed-shape-wallh', hidden: true }, wallHField.root, h('p', { class: 'ed-shape-help', text: T.wallHeightHelp }));
    const ceilMsg = h('p', { class: 'ed-msg ed-shape-msg', role: 'alert', hidden: true });
    // 天井の高さ: the room's height (the flat ceiling and the walls not sloped), the same field as the room panel's.
    const ceilHField = createField({ label: T.ceilHeight, unit: 'cm', number: true, onCommit: (raw) => commitRoom({ height: parseCm(raw) }, ceilHField) });
    ceilHField.root.dataset.part = 'ceil-height';
    const ceilPart = h('div', { class: 'ed-shape-ceil', 'data-part': 'ceiling' },
      h('h4', { class: 'ed-shape-subtitle', text: T.ceiling }), ceilHField.root,
      h('p', { class: 'ed-shape-help', text: T.ceilHeightHelp }), wallHPart, ceilSeg, ceilWhy, slopeFields, ceilMsg);
    // 壁を押し出す and 角を斜めに切る (design 2026-11-15): the numbers of the change shown on the figure, この形にする, やめる.
    const editField = (label, key) => createField({ label, unit: 'cm', number: true, onCommit: (raw) => commitEditField(key, raw) });
    const fFrom = editField(T.pushFrom, 'from'), fWidth = editField(T.pushWidth, 'width');
    const fD1 = editField(T.pushD1, 'd1'), fD2 = editField(T.pushD2, 'd2');
    const fC1 = editField(T.cutC1, 'c1'), fC2 = editField(T.cutC2, 'c2');
    const editBtns = (kind) => {
      const ok = btn('ed-btn-primary', 'check', T.editApply, { 'data-act': `${kind}-apply` });
      const no = btn('ed-btn-secondary', 'close', T.editCancel, { 'data-act': `${kind}-cancel` });
      ok.addEventListener('click', () => { if (!isOff(ok)) applyEdit(); });
      no.addEventListener('click', () => { if (!isOff(no)) cancelEdit(); });
      return { ok, no, row: h('div', { class: 'ed-actions' }, ok, no) };
    };
    const pushBtns = editBtns('push'), cutBtns = editBtns('cut');
    const pushSec = h('div', { class: 'ed-shape-edit ed-shape-push' }, h('h4', { class: 'ed-sec-title', text: T.pushTitle }),
      h('div', { class: 'ed-shape-editgrid' }, fFrom.root, fWidth.root, fD1.root, fD2.root),
      h('p', { class: 'ed-shape-help', text: T.pushHelp }), pushBtns.row);
    const cutSec = h('div', { class: 'ed-shape-edit ed-shape-cut' }, h('h4', { class: 'ed-sec-title', text: T.cutTitle }),
      h('div', { class: 'ed-shape-editgrid' }, fC1.root, fC2.root),
      h('p', { class: 'ed-shape-help', text: T.cutHelp }), cutBtns.row);
    const wallPanel = h('div', { class: 'ed-shape-panel ed-shape-wall', hidden: true }, wallTitle, lenField.root,
      h('p', { class: 'ed-shape-help', text: T.wallHelp }), h('div', { class: 'ed-actions' }, addCornerBtn), pushSec, wallMsg, openSec, ceilPart);
    const cornerTitle = h('h3', { class: 'ed-sec-title' });
    const angField = createField({ label: T.cornerAngle, unit: '°', number: true, onCommit: (raw) => commitCornerAngle(raw, angField) });
    const removeCornerBtn = btn('ed-btn-secondary', 'minus', T.removeCorner, { 'data-act': 'remove-corner' });
    removeCornerBtn.addEventListener('click', () => removeShapeCorner());
    const cornerMsg = h('p', { class: 'ed-msg ed-shape-msg', role: 'alert', hidden: true });
    // 角の高さ (design 2026-11-20): the top of this corner's upright edge; an inner, dented corner says it cannot.
    const cornerHField = createField({ label: T.cornerHeight, unit: 'cm', number: true, onCommit: (raw) => commitCornerHeight(raw, cornerHField) });
    cornerHField.root.dataset.part = 'corner-height';
    const cornerHWhy = h('p', { class: 'ed-shape-help ed-shape-cornerhwhy', text: T.cornerHeightInner, hidden: true });
    const cornerHPart = h('div', { class: 'ed-shape-cornerh' }, cornerHField.root, h('p', { class: 'ed-shape-help', text: T.cornerHeightHelp }));
    const cornerPanel = h('div', { class: 'ed-shape-panel ed-shape-corner', hidden: true }, cornerTitle, angField.root,
      h('p', { class: 'ed-shape-help', text: T.cornerHelp }), cornerHPart, cornerHWhy, h('div', { class: 'ed-actions' }, removeCornerBtn), cutSec, cornerMsg);

    // ひな形から作る: the four shapes over the room's present bounds, each drawn small on its button.
    const tplGrid = h('div', { class: 'ed-shape-tplgrid' });
    for (const t of model.TEMPLATES) {
      tplGrid.append(h('button', { type: 'button', class: 'ed-shape-tpl', 'data-template': t.kind },
        h('span', { class: 'ed-shape-tplpic' }), h('span', { class: 'ed-shape-tpllabel', text: t.label })));
    }
    tplGrid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-template]');
      if (b) applyTemplate(b.dataset.template);
    });
    const tplMsg = h('p', { class: 'ed-msg ed-shape-tplmsg', role: 'alert', hidden: true });
    const tpls = section(T.templates, h('p', { class: 'ed-shape-help', text: T.templatesHelp }), tplGrid, tplMsg);
    tpls.classList.add('ed-shape-tpls');
    const drawBtn = btn('ed-btn-secondary', 'edit', T.redraw, { 'data-act': 'draw' });
    drawBtn.addEventListener('click', () => startDrawing());
    const drawSec = section(T.freeDraw, h('p', { class: 'ed-shape-help', text: T.drawHelp }), h('div', { class: 'ed-actions' }, drawBtn));
    drawSec.classList.add('ed-shape-drawsec');

    // 天井の形: the attic templates and a level ceiling, each with a small side view.
    const side = (pts) => {
      const svg = doc.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 56 40');
      svg.setAttribute('class', 'ed-ceil-pic');
      svg.setAttribute('aria-hidden', 'true');
      const poly = doc.createElementNS(SVG_NS, 'polygon');
      poly.setAttribute('points', pts);
      svg.append(poly);
      return svg;
    };
    const ceilTpls = [['one', T.atticOne, '2,38 2,20 22,4 54,4 54,38'], ['two', T.atticTwo, '2,38 2,20 18,4 38,4 54,20 54,38'],
      ['flat', T.ceilingLevel, '2,38 2,4 54,4 54,38']];
    const ceilGrid = h('div', { class: 'ed-shape-tplgrid ed-shape-ceilgrid' }, ceilTpls.map(([kind, label, pts]) =>
      h('button', { type: 'button', class: 'ed-shape-tpl', 'data-ceiling-template': kind },
        h('span', { class: 'ed-shape-tplpic' }, side(pts)),
        h('span', { class: 'ed-shape-tpllabel' }, ...label.split(/(?=（)/).flatMap((part, i) => (i ? [h('wbr'), part] : [part]))))));
    ceilGrid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ceiling-template]');
      if (b && e.detail < 2) applyCeilingTemplate(b.dataset.ceilingTemplate);
    });
    const ceilTplMsg = h('p', { class: 'ed-msg ed-shape-tplmsg', role: 'alert', hidden: true });
    const ceilSec = section(T.ceilingTemplates, h('p', { class: 'ed-shape-help', text: T.ceilingTemplatesHelp }), ceilGrid, ceilTplMsg);
    ceilSec.classList.add('ed-shape-tpls', 'ed-shape-ceilsec');

    // 下がり天井 (design 2026-11-18): the room's boxes, each a row that opens its fields; 足す adds one in the middle.
    const dropList = h('ul', { class: 'ed-open-list ed-drop-list' });
    const dropNone = h('p', { class: 'ed-shape-help ed-drop-none', text: T.dropsNone });
    const dropField = (label, key) => {
      const f = createField({ label, unit: 'cm', number: true, onCommit: (raw) => commitDrop(key, raw, f) });
      f.root.dataset.drop = key;
      return f;
    };
    const dLeft = dropField(T.dropLeft, 'left'), dBack = dropField(T.dropBack, 'back');
    const dWidth = dropField(T.dropWidth, 'width'), dDepth = dropField(T.dropDepth, 'depth'), dLow = dropField(T.dropLow, 'low');
    const dropRemoveBtn = btn('ed-btn-secondary ed-btn-sm ed-btn-danger-text', 'trash', T.dropRemove, { 'data-act': 'remove-drop' });
    dropRemoveBtn.addEventListener('click', () => removeDrop());
    const dropEdit = h('div', { class: 'ed-open-edit ed-drop-edit', hidden: true },
      h('div', { class: 'ed-grid2' }, dLeft.root, dBack.root, dWidth.root, dDepth.root, dLow.root), h('div', { class: 'ed-actions' }, dropRemoveBtn));
    const dropAddBtn = btn('ed-btn-secondary ed-btn-sm', 'plus', T.dropAdd, { 'data-act': 'add-drop' });
    dropAddBtn.addEventListener('click', () => { if (!isOff(dropAddBtn)) addDrop(); });
    dropList.addEventListener('click', (e) => {
      const b = e.target.closest('[data-drop-row]');
      if (b) pickDrop(b.dataset.dropRow);
    });
    const dropMsg = h('p', { class: 'ed-msg ed-shape-msg ed-drop-msg', role: 'alert', hidden: true });
    const dropSec = section(T.drops, h('p', { class: 'ed-shape-help', text: T.dropsHelp }), dropNone, dropList, dropEdit, dropMsg,
      h('div', { class: 'ed-actions' }, dropAddBtn));
    dropSec.classList.add('ed-shape-dropsec');
    const createDropRow = () => h('li', {}, h('button', { type: 'button', class: 'ed-open-row', 'aria-expanded': 'false' },
      h('span', { class: 'ed-open-rowname' }), h('span', { class: 'ed-open-rowsub' }), ic('chevronDown', 16, 'ed-ic ed-open-chev')));
    const updateDropRow = (li, d, i) => {
      const b = li.firstChild;
      setAttr(b, 'data-drop-row', d.id);
      setAttr(b, 'aria-expanded', String(d.id === dropSel));
      setText(b.children[0], `${T.drops}${i + 1}`);
      setText(b.children[1], `下の高さ${model.formatCm(d.low)}cm · ${model.formatCm(d.width)}×${model.formatCm(d.depth)}cm`);
    };

    const undoBar = createUndoBar();
    const slotHint = h('p', { class: 'ed-shape-slothint', text: T.slotHint });
    const slot = h('div', { class: 'ed-shape-slot' }, slotHint, wallPanel, cornerPanel);
    const rootEl = h('div', { class: 'ed-view ed-shapeview', hidden: true },
      head, undoBar.root, lead, slot, plan.root, drawBar, ceilSec, dropSec, tpls, drawSec);
    // design 2026-11-20: the picked wall's or corner's panel is in a slot above the figure, of one height whatever is
    // picked (its panel scrolls in it), so the figure never moves as a wall or a corner is picked and the fields are
    // right above it; with nothing picked the slot says what to do.

    let shownSel = '';   // the wall or corner the panel shows ('kind:id'): another one puts its field's value in afresh
    let shownOpen = '';  // …and the door or window its fields show
    let shownDrop = '';  // …and the 下がり天井 box its fields show
    let slopeShown = '';  // the wall whose slope the 壁ぎわの高さ / 斜めの幅 fields show
    const say = (node, text) => {
      setText(node, text || '');
      show(node, !!text);
    };
    return {
      root: rootEl,
      plan,
      drawBtn,
      drawMsg,
      msgOf: (kind) => (kind === 'wall' ? wallMsg : cornerMsg),
      openMsg: openMsgEl,
      openEditEl: openEdit,
      openRow: (id) => Array.from(openList.querySelectorAll('[data-opening]')).find((b) => b.dataset.opening === id) ?? null,
      tplSay: (text) => say(tplMsg, text),
      ceilSay: (text) => say(ceilMsg, text),
      ceilTplSay: (text) => say(ceilTplMsg, text),
      dropSay: (text) => say(dropMsg, text),
      dropFieldOf: (key) => ({ left: dLeft, back: dBack, width: dWidth, depth: dDepth, low: dLow })[key],
      lowField,
      ceilHField,

      runField,
      undoBar,
      update(state) {
        undoBar.update(state);
        const outline = shapeShown();
        if (shapeSel && !outline.some((c) => c.id === shapeSel.id)) shapeSel = null;
        const sel = drawing ? null : shapeSel;
        // The doors and windows where the shape shown has them, and those of the picked wall from its left end.
        const placed = drawing ? [] : shapeOpenings(outline);
        const onWalls = sel?.kind === 'wall' ? placed.filter((p) => p.wall === sel.id).sort((a, b) => a.s0 - b.s0) : [];
        if (openSel && !onWalls.some((p) => p.id === openSel)) {
          // gone (taken away on another page, or its wall changed): the focus must not fall out of the panel with it
          if (sel?.kind === 'wall' && (openEdit.contains(doc.activeElement) || openList.contains(doc.activeElement))) {
            const wallId = sel.id;
            pendingFocus = () => plan.handle('wall', wallId) ?? plan.root;
          }
          openSel = null;
        }
        syncEdit(outline);
        const res = editResult();
        const preview = res?.outline && !res.same ? res.outline : null;
        const marks = sel && shapeEdit && !dragShape ? editMarks(outline, shapeEdit) : null;
        setText(sub, `角 ${outline.length} · 全体 ${sizeWords(outline)}`);
        for (const n of [lead, tpls, drawSec, ceilSec, dropSec]) show(n, !drawing);
        // 下がり天井: the room's boxes as stored (only while the figure shows the room's own shape)
        {
          const room = state.room;
          const list = room ? model.normalizeDrops(room.drops) ?? [] : [];
          if (dropSel && !list.some((d) => d.id === dropSel)) dropSel = null;
          show(dropNone, !list.length);
          show(dropList, list.length > 0);
          let i = 0;
          syncKeyed(dropList, list, (d) => d.id, createDropRow, (li, d) => updateDropRow(li, d, i++));
          const d = list.find((x) => x.id === dropSel) ?? null;
          const freshDrop = (d?.id ?? '') !== shownDrop;
          shownDrop = d?.id ?? '';
          show(dropEdit, !!d);
          if (d) {
            const b = model.outlineBounds(model.roomOutline(room));
            dLeft.sync(model.formatCm(round6(d.x - d.width / 2 - b.x0)), { force: freshDrop });
            dBack.sync(model.formatCm(round6(d.z - d.depth / 2 - b.z0)), { force: freshDrop });
            dWidth.sync(model.formatCm(d.width), { force: freshDrop });
            dDepth.sync(model.formatCm(d.depth), { force: freshDrop });
            dLow.sync(model.formatCm(d.low), { force: freshDrop });
          }
          setOff(dropAddBtn, list.length >= model.DROP_LIMITS.max || !canEdit());
        }
        show(drawBar, !!drawing);
        plan.update({
          outline: preview ?? outline,
          base: preview ? outline : null,
          span: marks?.span ?? null,
          knobs: marks?.knobs ?? [],
          pieces: showPieces ? floorFootprints(state) : [],
          // (while a push or a cut is shown, the figure shows the new shape: the doors, windows and slopes of the room as
          // it is come back once it is saved or dropped)
          slopes: drawing || preview ? [] : slopeShapes(state.room, outline),
          drops: drawing || preview ? [] : dropBoxes(state.room, outline),
          drop: dropSel,
          selected: preview ? null : sel,
          draw: drawing ? { points: drawing.points, hover: drawing.closing ? null : drawing.hover, closed: drawing.closing } : null,
          frame: drawing?.frame ?? dragShape?.frame ?? knobDrag?.frame ?? (sceneDrag?.shape ? sceneDrag.frame : null) ?? null,
          openings: preview ? [] : placed,
          opening: openSel,
        });
        const i = sel ? outline.findIndex((c) => c.id === sel.id) : -1;
        const key = i >= 0 ? `${sel.kind}:${sel.id}` : '';
        const fresh = key !== shownSel;
        shownSel = key;
        if (fresh && shapeMsg && shapeMsg.key !== key) shapeMsg = null;
        const onWall = i >= 0 && sel.kind === 'wall';
        const onCorner = i >= 0 && sel.kind === 'corner';
        show(wallPanel, onWall);
        show(cornerPanel, onCorner);
        show(slotHint, !onWall && !onCorner);
        show(slot, !drawing);
        if (fresh) slot.scrollTop = 0;
        if (onWall) {
          setText(wallTitle, `壁${i + 1}`);
          lenField.sync(model.formatCm(model.wallsOf(outline)[i].length), { force: fresh });
          show(openNone, !onWalls.length);
          show(openList, onWalls.length > 0);
          syncKeyed(openList, onWalls, (p) => p.id, createOpenRow, updateOpenRow);
          const p = onWalls.find((x) => x.id === openSel) ?? null;
          const freshOpen = fresh || (p?.id ?? '') !== shownOpen;
          shownOpen = p?.id ?? '';
          show(openEdit, !!p);
          if (p) {
            const door = model.OPENING_KINDS[p.kind].group === 'door';
            setText(openTitle, model.OPENING_KINDS[p.kind].label);
            offField.sync(model.formatCm(p.s0), { force: freshOpen });
            widField.sync(model.formatCm(p.width), { force: freshOpen });
            heiField.sync(model.formatCm(p.height), { force: freshOpen });
            sillField.sync(model.formatCm(p.sill), { force: freshOpen });
            show(sillField.root, !door);
            for (const b of moveBtns.slice(2)) show(b, !door);
            for (const b of moveBtns) setOff(b, !canEdit());
            const group = Object.entries(model.OPENING_KINDS).filter(([, k]) => k.group === (door ? 'door' : 'window'));
            setText(kindSel.labelEl, door ? T.doorKind : T.windowKind);
            setOptions(kindSel.select, group.map(([v, k]) => ({ value: v, label: k.label })));
            setValue(kindSel.select, p.kind);
            const hasSwing = model.SWING_KINDS.includes(p.kind), hasSide = model.SIDE_KINDS.includes(p.kind);
            show(swingSeg.root, hasSwing);
            show(hingeSeg.root, hasSide);
            show(openSeg.root, !door);
            if (p.kind === 'singleSlide') segWords(swingSeg, T.openingSide, ['部屋の内側', '部屋の外側']);
            else segWords(swingSeg, T.openingSwing, ['内開き', '外開き']);
            const sideLabel = { pairDoor: T.pairBig, singleSlide: T.slideTo, pocketSlide: T.pocketTo }[p.kind] ?? T.openingHinge;
            segWords(hingeSeg, sideLabel, ['左', '右']);
            swingSeg.set(p.swing);
            hingeSeg.set(p.hinge);
            openSeg.set(model.windowOpen(p));
            setText(removeOpenBtn.lastChild, door ? T.removeDoor : T.removeWindow);
          }
          for (const b of openAdd.children) setOff(b, openBusy > 0);
          say(openMsgEl, openMsg);
          // the ceiling over it, as the room has it (a wall of a shape not saved yet: not there to slope)
          const room = state.room;
          const saved = room ? model.roomOutline(room) : [];
          const own = saved.some((c) => c.id === sel.id) && model.sameShape(saved, outline);
          const can = own && model.slopeWallOk(saved, sel.id);
          const slope = own ? (model.normalizeSlopes(room.slopes, saved) ?? []).find((v) => v.wall === sel.id) ?? null : null;
          show(ceilPart, own);
          if (own) ceilHField.sync(model.formatCm(room.height), { force: fresh });
          for (const b of ceilButtons) {
            setAttr(b, 'aria-pressed', String(b.dataset.ceiling === (slope ? 'slope' : 'flat')));
            const off = b.dataset.ceiling === 'slope' && !slope && !can;
            setOff(b, off);
            setAttr(b, 'aria-describedby', off && own ? ceilWhy.id : null);
          }
          setText(ceilWhy, can || slope ? '' : model.slopeProblem(room, { wall: sel.id, low: 100, run: 100 }) ?? '');
          show(ceilWhy, own && !can && !slope);
          show(slopeFields, !!slope);
          show(wallHPart, own && can && !slope);
          if (own && can && !slope) wallHField.sync(model.formatCm(room.height), { force: fresh || slopeShown !== '' });
          else wallHField.setError('');
          const anew = fresh || slopeShown !== (slope ? sel.id : '');
          slopeShown = slope ? sel.id : '';
          if (anew && !slope) {
            lowField.setError('');
            runField.setError('');
          }
          if (slope) {
            const key2 = `${sel.id}:${slope.low}:${slope.run}`;
            lowField.sync(model.formatCm(slope.low), { force: anew });
            runField.sync(model.formatCm(slope.run), { force: anew });
            if (changed(slopeInfo, [key2, room.height])) {
              setText(slopeInfo, `角度 約${model.slopeAngle(room, slope)}° · 水平な天井は${model.formatCm(room.height)}cm。${T.slopeHelp}`);
            }
          }
          if (fresh) say(ceilMsg, '');
        } else if (onCorner) {
          setText(cornerTitle, `角${i + 1}`);
          angField.sync(model.formatCm(model.cornerAngle(outline, i)), { force: fresh });
          // 角の高さ: of the room as saved (a corner of a shape not saved yet has none to change)
          const room = state.room;
          const saved = room ? model.roomOutline(room) : [];
          const own = !!room && saved.some((c) => c.id === sel.id) && model.sameShape(saved, outline);
          const onHull = own && model.hullCornerIds(saved).has(sel.id);
          show(cornerHPart, onHull);
          show(cornerHWhy, own && !onHull);
          if (onHull) cornerHField.sync(model.formatCm(Math.round(model.cornerTop(room, sel.id) * 10) / 10), { force: fresh });
          else cornerHField.setError('');
        }
        if (onWall && shapeEdit?.kind === 'push') {
          const e = shapeEdit;
          fFrom.sync(model.formatCm(e.from), { force: fresh });
          fWidth.sync(model.formatCm(e.width), { force: fresh });
          fD1.sync(model.formatCm(e.d1), { force: fresh });
          fD2.sync(model.formatCm(e.d2), { force: fresh });
        } else if (onCorner && shapeEdit?.kind === 'cut') {
          fC1.sync(model.formatCm(shapeEdit.c1), { force: fresh });
          fC2.sync(model.formatCm(shapeEdit.c2), { force: fresh });
        }
        const waiting = editPending(shapeEdit);
        for (const b of [pushBtns, cutBtns]) {
          setOff(b.ok, !preview);
          setOff(b.no, !waiting);
        }
        const msg = shapeMsg && shapeMsg.key === key ? shapeMsg.text : (res?.error ?? '');
        say(wallMsg, onWall ? msg : '');
        say(cornerMsg, onCorner ? msg : '');
        if (drawing) {
          setText(drawCount, `角 ${cornerCount(drawing.points.length)}`);
          setOff(drawUndo, !drawing.points.length || drawing.closing);
          say(drawMsg, drawing.msg);
        } else {
          // The templates over the bounds shown (a room too small for one: drawn over the sample room's).
          const b = model.outlineBounds(outline);
          if (changed(tplGrid, [b.x0, b.x1, b.z0, b.z1])) {
            for (const button of tplGrid.children) {
              const kind = button.dataset.template;
              const res = model.templateOutline(kind, b);
              const shape = res.outline ?? model.templateOutline(kind, { x0: -180, x1: 180, z0: -135, z1: 135 }).outline;
              button.firstChild.replaceChildren(miniPlan(doc, shape ?? []));
            }
          }
        }
      },
    };
  }

  // 形を直す: the shape view of the room on screen, the focus on its figure.
  function openShape() {
    if (!S?.room || !canEdit() || view !== 'room') return;
    part = 'room';
    shapeOpen = true;
    shapeRoomId = S.room.id;
    shapeSel = null;
    shapeMsg = null;
    openSel = null;
    openMsg = '';
    drawing = null;
    dragShape = null;
    shapeView.tplSay('');
    pendingFocus = () => shapeView.plan.root;
    rerender();
  }

  // Before 戻す・やり直す: a push or a cut shown and a drag under way are dropped (the pick stays).
  function dropShapeWork() {
    shapeEdit = null;
    knobDrag = null;
    shapeMsg = null;
    shapeView.plan.cancel();
    dragShape = null;
  }

  // Leaves the shape view: what was picked, dragged or drawn there is dropped (saves already sent go on).
  function leaveShape() {
    if (shapeView.plan.isBig()) shapeView.plan.setBig(false);
    shapeView.plan.setZoom({ k: 1 });
    shapeOpen = false;
    shapeSel = null;
    shapeEdit = null;
    knobDrag = null;
    shapeMsg = null;
    openSel = null;
    openMsg = '';
    drawing = null;
    if (dragShape) {
      shapeView.plan.cancel();
      dragShape = null;
    }
  }

  // ← and the last Esc: the room view again, the focus on 形を直す.
  function closeShape() {
    if (!shapeOpen) return;
    const refocus = focusInShape();
    leaveShape();
    if (refocus) pendingFocus = () => roomView.editShape;
    rerender();
  }

  // Esc and device back in the shape view, one step each: a drag is undone, a drawing stops, the picked door or window
  // is let go, then the picked wall or corner, then the room view comes back (design 2026-11-05 §7.5, §7.8).
  function shapeBack() {
    if (knobDrag || editPending(shapeEdit)) {
      cancelEdit();
    } else if (dragShape) {
      shapeView.plan.cancel();
      dragShape = null;
      rerender();
    } else if (drawing) {
      stopDrawing();
    } else if (openSel) {
      const id = openSel;
      const inside = doc.activeElement?.closest?.('.ed-open-edit');
      openSel = null;
      if (inside) pendingFocus = () => shapeView.openRow(id);
      rerender();
    } else if (shapeSel) {
      shapeSel = null;
      openMsg = '';
      rerender();
    } else {
      closeShape();
    }
  }

  // The shape view's keys: Esc as above; with a corner picked, the arrows move it 1 cm (Shift: 10 cm) and Delete or
  // Backspace takes it away, from the figure, the 3D view or the page (elsewhere in the panel they keep their meaning).
  function shapeKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      shapeBack();
      return;
    }
    if (drawing || dragShape || shapeSel?.kind !== 'corner') return;
    const t = e.target;
    if (!t?.closest?.('.ed-plan') && (t?.closest?.('.panel') || fellFromPanel(t))) return;
    const arrow = ARROWS[e.key];
    if (arrow) {
      e.preventDefault();
      nudgeCorner(arrow, e.shiftKey ? 10 : 1);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (!e.repeat) removeShapeCorner();
    }
  }

  // A refusal about a wall or a corner, on its panel (shown while that one is picked), scrolled into sight.
  function sayShape(sel, text) {
    shapeMsg = text ? { key: `${sel.kind}:${sel.id}`, text } : null;
    if (text) pendingReveal = () => shapeView.msgOf(sel.kind);
    rerender();
  }

  function onShapeSelect(sel) {
    if (drawing || view !== 'shape' || sameSel(sel, shapeSel)) return;
    // A push or a cut waiting is not thrown away by a tap elsewhere (design 2026-11-15).
    if (editPending(shapeEdit) && shapeSel) {
      sayShape(shapeSel, T.editWaiting);
      return;
    }
    shapeSel = sel;
    openSel = null;
    openMsg = '';
    shapeEdit = null;
    rerender();
  }

  // A corner dragged in the figure: snapped to its neighbours (whole cm, 45° lines, design §7.5); the figure follows,
  // in the frame it had when the drag began (so the corner stays under the pointer). Saved on the drop.
  function draggedOutline(base, id, raw) {
    const n = base.length, i = base.findIndex((c) => c.id === id);
    const p = model.snapCorner(raw, [base[(i - 1 + n) % n], base[(i + 1) % n]]);
    return base.map((c, j) => (j === i ? { ...c, x: p.x, z: p.z } : c));
  }

  function onShapeDrag(id, raw, gesture) {
    if (drawing || view !== 'shape' || !raw || editPending(shapeEdit)) return;
    if (dragShape?.gesture !== gesture) {
      dragShape = null;
      const base = shapeShown();
      if (!base.some((c) => c.id === id)) return;
      dragShape = { id, gesture, base, frame: model.outlineBounds(base), outline: base };
    }
    dragShape.outline = draggedOutline(dragShape.base, id, raw);
    rerender();
  }

  function onShapeDrop(id, raw, gesture) {
    const d = dragShape;
    if (!d || d.gesture !== gesture) return;
    dragShape = null;
    const sel = { kind: 'corner', id };
    shapeMsg = null;
    const err = reshape(raw ? draggedOutline(d.base, id, raw) : d.outline, { say: (text) => sayShape(sel, text) });
    if (err) sayShape(sel, err);
    rerender();
  }

  function onShapeDragCancel(id, gesture) {
    if (dragShape?.gesture !== gesture) return;
    dragShape = null;
    rerender();
  }

  // ------------------------------------------------- 壁を押し出す・角を斜めに切る (design 2026-11-15)

  const snap5 = (v) => Math.round(v / 5) * 5 + 0;
  const lcg = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const editPending = (e) => !!e && (e.kind === 'push' ? !!(e.d1 || e.d2) : e.c1 > 0 && e.c2 > 0);

  // The push or cut of the wall or corner picked, nothing moved yet: the middle third of a wall (all of one under 90 cm).
  function freshEdit(sel, outline) {
    const i = sel ? outline.findIndex((c) => c.id === sel.id) : -1;
    if (i < 0) return null;
    const seed = 1 + Math.floor(Math.random() * 2147483645);   // the new corners' ids stay the same while it is shown
    if (sel.kind === 'corner') return { kind: 'cut', id: sel.id, c1: 0, c2: 0, seed };
    const L = model.wallsOf(outline)[i].length, third = snap5(L / 3);
    return L < 90 ? { kind: 'push', id: sel.id, from: 0, width: L, d1: 0, d2: 0, len: L, seed }
      : { kind: 'push', id: sel.id, from: third, width: Math.min(third, L - third), d1: 0, d2: 0, len: L, seed };
  }

  // The edit follows the pick; one not moved yet follows its wall's length too.
  function syncEdit(outline) {
    const sel = drawing ? null : shapeSel;
    const kind = sel?.kind === 'wall' ? 'push' : sel?.kind === 'corner' ? 'cut' : null;
    if (!kind) {
      shapeEdit = null;
      return;
    }
    const e = shapeEdit;
    if (!e || e.kind !== kind || e.id !== sel.id) {
      shapeEdit = freshEdit(sel, outline);
      return;
    }
    if (kind === 'push' && !editPending(e)) {
      const i = outline.findIndex((c) => c.id === e.id);
      const L = i >= 0 ? model.wallsOf(outline)[i].length : 0;
      if (Math.abs(L - e.len) > 1e-6) shapeEdit = freshEdit(sel, outline);
    }
  }

  // The new outline (or the refusal) of the edit waiting; null while nothing is moved.
  function editResult() {
    const e = shapeEdit;
    if (!editPending(e)) return null;
    const base = shapeShown();
    return e.kind === 'push'
      ? model.pushWall(base, e.id, e, { rand: lcg(e.seed) })
      : model.cutCorner(base, e.id, e.c1, e.c2, { rand: lcg(e.seed) });
  }

  // The knobs on the figure and the part of the wall pushed, from the room as it is.
  function editMarks(outline, e) {
    const n = outline.length, i = outline.findIndex((c) => c.id === e.id);
    if (i < 0) return null;
    const ws = model.wallsOf(outline);
    const deg = (x, z) => (Math.atan2(z, x) * 180) / Math.PI - 90;   // the knob's arrows point along (x, z)
    if (e.kind === 'push') {
      const w = ws[i], ox = 0 - w.nx, oz = 0 - w.nz;
      const at = (t, d) => ({ x: w.a.x + w.ux * t + ox * d, z: w.a.z + w.uz * t + oz * d });
      const A = at(e.from, 0), B = at(e.from + e.width, 0), A2 = at(e.from, e.d1), B2 = at(e.from + e.width, e.d2);
      const off = { x: ox * 26, y: oz * 26 }, rot = deg(ox, oz);
      return {
        span: { a: A, b: B },
        knobs: [
          { key: 'w1', kind: 'width', ...A, label: '押し出す範囲の始まり' },
          { key: 'w2', kind: 'width', ...B, label: '押し出す範囲の終わり' },
          // a little inside the moved part, so the wall's length outside it stays readable
          { key: 'p', kind: 'push', x: (A2.x + B2.x) / 2, z: (A2.z + B2.z) / 2, off: { x: -ox * 20, y: -oz * 20 }, rot, label: '押し出す（両端そろえて）' },
          { key: 'e1', kind: 'end', ...A2, off, text: '①', label: '①側だけ押し出す' },
          { key: 'e2', kind: 'end', ...B2, off, text: '②', label: '②側だけ押し出す' },
        ],
      };
    }
    const before = ws[(i - 1 + n) % n], after = ws[i], V = outline[i];
    const mx = (after.ux - before.ux) / 2, mz = (after.uz - before.uz) / 2, ml = Math.hypot(mx, mz) || 1;
    const c1 = Math.min(e.c1, before.length), c2 = Math.min(e.c2, after.length);
    const cut = editPending(e);
    const at = cut ? { x: V.x + (after.ux * c2 - before.ux * c1) / 2, z: V.z + (after.uz * c2 - before.uz * c1) / 2 } : { x: V.x, z: V.z };
    return {
      span: null,
      knobs: [{ key: 'c', kind: 'cut', ...at, off: cut ? null : { x: (mx / ml) * 28, y: (mz / ml) * 28 }, rot: deg(mx, mz), label: '角を斜めに切る' }],
    };
  }

  function onKnobStart(key, gesture, start) {
    if (!shapeEdit || drawing || view !== 'shape') return;
    knobDrag = { key, gesture, base: { ...shapeEdit }, start, frame: model.outlineBounds(shapeShown()) };
  }

  // A knob dragged to (x, z): the numbers it stands for, in 5 cm steps.
  function moveKnob(d, pt) {
    const e = shapeEdit, b = d.base, outline = shapeShown();
    if (!e || e.id !== b.id || !pt || !d.start) return;
    const i = outline.findIndex((c) => c.id === e.id);
    if (i < 0) return;
    const ws = model.wallsOf(outline), dx = pt.x - d.start.x, dz = pt.z - d.start.z;
    const min = model.SHAPE_LIMITS.wallMin;
    if (e.kind === 'push') {
      const w = ws[i], L = w.length, along = dx * w.ux + dz * w.uz, out = 0 - (dx * w.nx + dz * w.nz);
      const end = b.from + b.width;
      if (d.key === 'w1') {
        const v = b.from + along;
        e.from = v < 2.5 ? 0 : Math.max(0, Math.min(snap5(v), end - Math.min(min, end)));
        e.width = end - e.from;
      } else if (d.key === 'w2') {
        const v = end + along;
        e.width = (v > L - 2.5 ? L : Math.max(b.from + Math.min(min, L - b.from), Math.min(snap5(v), L))) - b.from;
      } else {
        const m = snap5(out);
        if (d.key !== 'e2') e.d1 = b.d1 + m;
        if (d.key !== 'e1') e.d2 = b.d2 + m;
      }
    } else {
      const n = outline.length, before = ws[(i - 1 + n) % n], after = ws[i];
      const mx = (after.ux - before.ux) / 2, mz = (after.uz - before.uz) / 2, mm = mx * mx + mz * mz || 1;
      const m = snap5((dx * mx + dz * mz) / mm);
      e.c1 = Math.max(0, Math.min(before.length, b.c1 + m));
      e.c2 = Math.max(0, Math.min(after.length, b.c2 + m));
    }
  }

  function onKnob(key, pt, gesture) {
    if (knobDrag?.gesture !== gesture) return;
    moveKnob(knobDrag, pt);
    rerender();
  }

  function onKnobDrop(key, pt, gesture) {
    if (knobDrag?.gesture !== gesture) return;
    if (pt) moveKnob(knobDrag, pt);
    knobDrag = null;
    if (shapeMsg && shapeSel && shapeMsg.text === T.editWaiting) shapeMsg = null;
    rerender();
  }

  // A number typed in 壁を押し出す or 角を斜めに切る.
  function commitEditField(key, raw) {
    const e = shapeEdit;
    if (!e) return undefined;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    const outline = shapeShown(), i = outline.findIndex((c) => c.id === e.id);
    if (i < 0) return undefined;
    const ws = model.wallsOf(outline), min = model.SHAPE_LIMITS.wallMin;
    if (e.kind === 'push') {
      const L = ws[i].length;
      if (key === 'from') e.from = Math.max(0, Math.min(v, L - Math.min(min, L)));
      if (key === 'from' || key === 'width') {
        const want = key === 'width' ? v : e.width;
        e.width = Math.max(Math.min(min, L - e.from), Math.min(want, L - e.from));
      }
      if (key === 'd1') e.d1 = v;
      if (key === 'd2') e.d2 = v;
    } else {
      const n = outline.length, c = Math.max(0, v);
      if (key === 'c1') e.c1 = Math.min(c, ws[(i - 1 + n) % n].length);
      if (key === 'c2') e.c2 = Math.min(c, ws[i].length);
      // One side typed with the other still 0 cuts both alike (a 45° slant at a right angle).
      if (key === 'c1' && !e.c2) e.c2 = Math.min(c, ws[i].length);
      if (key === 'c2' && !e.c1) e.c1 = Math.min(c, ws[(i - 1 + n) % n].length);
    }
    if (shapeMsg?.text === T.editWaiting) shapeMsg = null;
    rerender();
    // The field is still marked as being typed in during this call; once it is not, show the number as kept.
    queueMicrotask(rerender);
    return undefined;
  }

  // この形にする: the change shown becomes the room's shape (saved as every other edit, furniture moved in if asked).
  function applyEdit() {
    const sel = shapeSel, res = editResult();
    if (!sel || !res || res.same) return;
    if (res.error) {
      sayShape(sel, res.error);
      return;
    }
    shapeMsg = null;
    const err = reshape(res.outline, { say: (text) => sayShape(sel, text) });
    if (err) {
      sayShape(sel, err);
      return;
    }
    const refocus = focusInShape() || shapeView.root.contains(doc.activeElement);
    shapeEdit = null;
    shapeSel = null;
    if (refocus) pendingFocus = () => shapeView.plan.root;
    rerender();
  }

  // やめる (and Esc): the change goes, the wall or corner stays picked.
  function cancelEdit() {
    if (knobDrag) {
      shapeView.plan.cancel();
      knobDrag = null;
    }
    shapeEdit = freshEdit(shapeSel, shapeShown());
    shapeMsg = null;
    rerender();
  }

  // A push or a cut waiting: other shape edits wait too, and say why (design 2026-11-15).
  function editBlocks(say) {
    if (!editPending(shapeEdit)) return false;
    if (say) say(T.editWaiting);
    else if (shapeSel) sayShape(shapeSel, T.editWaiting);
    return true;
  }

  function nudgeCorner([dx, dz], step) {
    if (editBlocks()) return;
    const sel = shapeSel;
    const shown = shapeShown();
    const i = shown.findIndex((c) => c.id === sel.id);
    if (i < 0) return;
    const next = shown.map((c, j) => (j === i ? { ...c, x: Math.round(c.x + dx * step), z: Math.round(c.z + dz * step) } : c));
    shapeMsg = null;
    const err = reshape(next, { say: (text) => sayShape(sel, text) });
    if (err) sayShape(sel, err);
  }

  // 長さ: wall k gets that length (its end corner moves, the walls after it keep their directions, design §7.3).
  function commitWallLength(raw, field) {
    const sel = shapeSel;
    if (sel?.kind !== 'wall') return undefined;
    if (editPending(shapeEdit)) return T.editWaiting;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    if (v === parseCm(field.shown)) return undefined;
    const res = model.setWallLength(shapeShown(), sel.id, v);
    return res.error || reshape(res.outline, { say: (text) => field.setError(text) });
  }

  // 角度（内側）: corner k gets that inside angle (the wall after it turns, design §7.3).
  function commitCornerAngle(raw, field) {
    const sel = shapeSel;
    if (sel?.kind !== 'corner') return undefined;
    if (editPending(shapeEdit)) return T.editWaiting;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    if (v === parseCm(field.shown)) return undefined;
    const res = model.setCornerAngle(shapeShown(), sel.id, v);
    return res.error || reshape(res.outline, { say: (text) => field.setError(text) });
  }

  // ------------------------------------------------------------- 斜めの天井 (design 2026-11-11 §1, §3)

  // The sloped parts of the ceiling for the figure: each slope's floor under its slanted part, its low height and its
  // wall (only while the figure shows the room's own shape).
  function slopeShapes(room, outline) {
    if (!room) return [];
    const saved = model.roomOutline(room);
    if (!model.sameShape(saved, outline)) return [];
    return model.roomSlopes(room).map((v) => ({ wall: v.wall, low: v.low, area: model.slopeArea(saved, v) }));
  }

  // ------------------------------------------------------------- 下がり天井 (design 2026-11-18)

  // The boxes for the figure (only while it shows the room's own shape).
  function dropBoxes(room, outline) {
    if (!room || !model.sameShape(model.roomOutline(room), outline)) return [];
    return model.roomDrops(room);
  }

  const dropsOf = (room) => model.normalizeDrops(room?.drops) ?? [];

  function pickDrop(id) {
    dropSel = dropSel === id ? null : id;
    shapeView.dropSay('');
    rerender();
  }

  // 下がり天井を足す: one in the middle of the room, picked.
  function addDrop() {
    const room = S?.room;
    if (!room || !canEdit()) return;
    shapeView.dropSay('');
    const d = model.defaultDrop(room);
    if (!d) {
      shapeView.dropSay(T.dropTooLow);
      return;
    }
    // (a second 足す tapped before the first is saved adds a second box, with its own id)
    let id = d.id;
    actions.setRoomDrops(room.id, (list) => {
      if (list.length >= model.DROP_LIMITS.max) return list;
      id = list.some((x) => x.id === d.id) ? model.newDropId(list) : d.id;
      return [...list, { ...d, id }];
    }).then(() => {
      if (dropsOf(S?.room).some((x) => x.id === id)) dropSel = id;
      pendingFocus = () => shapeView.dropFieldOf('low')?.input;
    }, (err) => {
      if (err?.code === 'invalid') shapeView.dropSay(err.message);
      else report(err);
    }).finally(rerender);
  }

  function removeDrop() {
    const room = S?.room;
    if (!room || !dropSel || !canEdit()) return;
    const id = dropSel;
    actions.setRoomDrops(room.id, (list) => list.filter((d) => d.id !== id)).then(() => {
      if (dropSel === id) dropSel = null;
      pendingFocus = () => doc.querySelector('.ed-shapeview [data-act="add-drop"]');
    }, (err) => {
      if (err?.code === 'invalid') shapeView.dropSay(err.message);
      else report(err);
    }).finally(rerender);
  }

  // A field of the picked box: 左の壁から / 奥の壁から move it (its size stays), 横幅 / 奥行き grow it from its left / back
  // side, 下の高さ its underside.
  function commitDrop(key, raw, field) {
    const room = S?.room;
    const list = dropsOf(room);
    const d = list.find((x) => x.id === dropSel);
    if (!room || !d) return undefined;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    const b = model.outlineBounds(model.roomOutline(room));
    const x0 = d.x - d.width / 2, z0 = d.z - d.depth / 2;
    const next = { ...d };
    if (key === 'left') next.x = round6(b.x0 + v + d.width / 2);
    if (key === 'back') next.z = round6(b.z0 + v + d.depth / 2);
    if (key === 'width') Object.assign(next, { width: v, x: round6(x0 + v / 2) });
    if (key === 'depth') Object.assign(next, { depth: v, z: round6(z0 + v / 2) });
    if (key === 'low') next.low = v;
    if (JSON.stringify(next) === JSON.stringify(d)) return undefined;
    const problem = model.dropProblem(room, next, { strict: true });
    if (problem) return problem;
    // only the field changed is written over the box as saved by then (another field may still be on its way)
    const patch = Object.fromEntries(['x', 'z', 'width', 'depth', 'low'].filter((k) => next[k] !== d[k]).map((k) => [k, next[k]]));
    actions.setRoomDrops(room.id, (now) => now.map((x) => (x.id === d.id ? { ...x, ...patch } : x))).catch((err) => {
      if (err?.code === 'invalid') field.setError(err.message);
      else report(err);
    }).finally(rerender);
    return undefined;
  }

  // 水平 / 斜め on the picked wall: 斜め starts from defaultSlope.
  function pickCeiling(kind) {
    const room = S?.room;
    const sel = shapeSel;
    if (!room || sel?.kind !== 'wall' || !canEdit()) return;
    shapeView.ceilSay('');
    const slope = kind === 'slope' ? model.defaultSlope(room, sel.id) : null;
    actions.setRoomSlope(room.id, sel.id, slope).then(() => {
      if (kind === 'slope') pendingFocus = () => shapeView.lowField.input;
    }, (err) => {
      if (err?.code === 'invalid') shapeView.ceilSay(err.message);
      else report(err);
    }).finally(rerender);
  }

  // 角の高さ of the picked corner: lower than the room lowers the ceiling toward it; the room's height or more: flat.
  function commitCornerHeight(raw, field) {
    const room = S?.room;
    const sel = shapeSel;
    if (!room || sel?.kind !== 'corner' || !canEdit()) return undefined;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    const H = Number(room.height);
    if (v > H) return T.wallHeightOver(model.formatCm(H));
    if (Math.abs(v - model.cornerTop(room, sel.id)) < 0.05) return undefined;
    if (v < H) {
      const problem = model.cornerHeightProblem(room, sel.id, v);
      if (problem) return problem;
    }
    actions.setRoomCornerHeight(room.id, sel.id, v >= H ? null : v).catch((err) => {
      if (err?.code === 'invalid') field.setError(err.message);
      else report(err);
    }).finally(rerender);
    return undefined;
  }

  // この壁の高さ of a flat wall: lower than the room slopes the ceiling from it (model.wallHeightSlope).
  function commitWallHeight(raw, field) {
    const room = S?.room;
    const sel = shapeSel;
    if (!room || sel?.kind !== 'wall' || !canEdit()) return undefined;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    const H = Number(room.height);
    if (v > H) return T.wallHeightOver(model.formatCm(H));
    const slope = model.wallHeightSlope(room, sel.id, v);
    if (!slope) return undefined;
    const problem = model.slopeProblem(room, { wall: sel.id, ...slope });
    if (problem) return problem;
    actions.setRoomSlope(room.id, sel.id, slope).then(() => {
      pendingFocus = () => shapeView.lowField.input;
    }, (err) => {
      if (err?.code === 'invalid') field.setError(err.message);
      else report(err);
    }).finally(rerender);
    return undefined;
  }

  // 壁ぎわの高さ / 斜めの幅 of the picked wall's slope.
  function commitSlope(key, raw, field) {
    const room = S?.room;
    const sel = shapeSel;
    if (!room || sel?.kind !== 'wall') return undefined;
    const slope = (model.normalizeSlopes(room.slopes, model.roomOutline(room)) ?? []).find((v) => v.wall === sel.id);
    if (!slope) return undefined;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    if (v === slope[key]) return undefined;
    const next = { low: slope.low, run: slope.run, [key]: v };
    const problem = model.slopeProblem(room, { wall: sel.id, ...next });
    if (problem) return problem;
    actions.setRoomSlope(room.id, sel.id, next).catch((err) => {
      if (err?.code === 'invalid') field.setError(err.message);
      else report(err);
    }).finally(rerender);
    return undefined;
  }

  // 天井の形: 屋根裏（片側が斜め）, 屋根裏（両側が斜め） or 天井を水平に, over the room as it is. Slopes the room has
  // that it would change are asked about first (as a shape template asks); the same ceiling again says so.
  let ceilAsking = false;
  async function applyCeilingTemplate(kind) {
    let room = S?.room;
    if (!room || !canEdit() || ceilAsking) return;
    shapeView.ceilTplSay('');
    const make = (r) => (kind === 'flat' ? { slopes: [] } : model.atticSlopes(r, kind));
    const now = (r) => model.normalizeSlopes(r.slopes, model.roomOutline(r)) ?? [];
    let res = make(room);
    if (res.error) {
      shapeView.ceilTplSay(res.error);
      return;
    }
    const same = (r, list) => JSON.stringify(now(r)) === JSON.stringify(model.normalizeSlopes(list, model.roomOutline(r)) ?? []);
    // 天井を水平に also puts every lowered corner back up (design 2026-11-20)
    const corners = (r) => (kind === 'flat' ? model.normalizeCornerHeights(r.cornerHeights, model.roomOutline(r)) ?? [] : []);
    if (same(room, res.slopes) && !corners(room).length) {
      shapeView.ceilTplSay(T.ceilingSame);
      return;
    }
    if (now(room).length || corners(room).length) {
      const ask = kind === 'flat'
        ? { title: T.ceilingFlatTitle, body: T.ceilingReplaceBody, confirmLabel: T.ceilingFlatOk }
        : { title: T.ceilingReplaceTitle({ one: T.atticOne, two: T.atticTwo }[kind] ?? ''), body: T.ceilingReplaceBody, confirmLabel: T.replaceOk };
      ceilAsking = true;
      let ok = false;
      try {
        ok = await ui.confirm(ask);
      } finally {
        ceilAsking = false;
      }
      if (!ok || S?.room?.id !== room.id || !canEdit()) return;
      room = S.room;
      res = make(room);
      if (res.error) {
        shapeView.ceilTplSay(res.error);
        return;
      }
      if (same(room, res.slopes) && !corners(room).length) return;
    }
    // the pieces that would hit the new ceiling are told by the save itself; that message is not covered over
    const hits = model.ceilingHits({ ...room, slopes: res.slopes, ...(kind === 'flat' ? { cornerHeights: [] } : {}) }, S.furniture).length;
    // the corners first, so that the slopes' save does not tell of pieces only the lowered corners hit
    const level = corners(room).length ? actions.setRoomCornerHeight(room.id, null, null) : Promise.resolve();
    level.then(() => actions.setRoomSlopes(room.id, res.slopes)).then(() => { if (!hits) toast(T.ceilingSaved); }, (err) => {
      if (err?.code === 'invalid') shapeView.ceilTplSay(err.message);
      else report(err);
    }).finally(rerender);
  }

  // 角を足す: a corner in the middle of the picked wall, picked and focused. Where a door or a window stands in the
  // middle, the corner goes beside it (model.cornerSpot), so nothing has to move.
  function addShapeCorner() {
    const sel = shapeSel;
    if (sel?.kind !== 'wall' || drawing || editBlocks()) return;
    const shown = shapeShown();
    const wall = model.wallsOf(shown).find((w) => w.id === sel.id);
    const at = wall ? model.cornerSpot(shapeOpenings(shown), wall) : null;
    const res = model.insertCorner(shown, sel.id, { id: model.newCornerId(shown), ...(at == null ? {} : { at }) });
    if (res.error) {
      sayShape(sel, res.error);
      return;
    }
    shapeMsg = null;
    const err = reshape(res.outline, {
      say: (text) => {
        shapeSel = sel;
        sayShape(sel, text);
      },
    });
    if (err) {
      sayShape(sel, err);
      return;
    }
    shapeSel = { kind: 'corner', id: res.id };
    pendingFocus = () => shapeView.plan.handle('corner', res.id);
    rerender();
  }

  // この角を消す (and Delete): the wall before it runs on to the next corner. It stays pressable at 3 corners and
  // says why it cannot.
  function removeShapeCorner() {
    const sel = shapeSel;
    if (sel?.kind !== 'corner' || drawing || editBlocks()) return;
    const res = model.removeCorner(shapeShown(), sel.id);
    if (res.error) {
      sayShape(sel, res.error);
      return;
    }
    shapeMsg = null;
    const err = reshape(res.outline, {
      say: (text) => {
        shapeSel = sel;
        sayShape(sel, text);
      },
    });
    if (err) {
      sayShape(sel, err);
      return;
    }
    const refocus = focusInShape();
    shapeSel = null;
    if (refocus) pendingFocus = () => shapeView.plan.root;
    rerender();
  }

  // ------------------------------------------------------------------- ドア・窓 (design 2026-11-12)

  // The room's doors and windows as the figure shows them: where they stand, or, on a shape the room does not have yet
  // (a corner being dragged, a save under way), where that shape would have them.
  function shapeOpenings(outline) {
    const room = S?.room;
    if (!room || !Array.isArray(room.openings) || !room.openings.length) return [];
    if (outlineKey(outline) === outlineKey(model.roomOutline(room))) return model.placedOpenings(room);
    return model.placedOpenings({ ...room, openings: model.reshapeOpenings(room, outline).openings }, outline);
  }

  // A refusal about the picked wall's doors and windows, under them, scrolled into sight.
  function sayOpening(text) {
    openMsg = text || '';
    if (text) pendingReveal = () => shapeView.openMsg;
    rerender();
  }

  const openingFailed = (err) => {
    if (err?.code === 'invalid' || err?.code === 'not_found') sayOpening(err.message);
    else report(err);
  };

  // The shapes still being saved first: a door or a window is written onto the walls the room has.
  const shapesSettled = () => (shapeSaves > 0 ? shapeQueue.catch(() => {}) : Promise.resolve());

  // A row of the list: its fields open under the list; pressed again they close.
  function pickOpening(id) {
    if (shapeSel?.kind !== 'wall') return;
    openSel = openSel === id ? null : id;
    openMsg = '';
    rerender();
  }

  // この壁に足す: one of that kind where the wall has room (model.fitOpening), picked, the focus on its row.
  async function addOpening(kind) {
    const sel = shapeSel, room = S?.room;
    if (!room || sel?.kind !== 'wall' || drawing || openBusy) return;
    openBusy += 1;
    openMsg = '';
    rerender();
    try {
      await shapesSettled();
      if (!shapeOpen || S?.room?.id !== room.id || !sameSel(shapeSel, sel)) return;
      const id = await actions.addOpening(room.id, sel.id, kind);
      if (shapeOpen && sameSel(shapeSel, sel)) {
        openSel = id;
        pendingFocus = () => shapeView.openRow(id);
      }
    } catch (err) {
      openingFailed(err);
    } finally {
      openBusy -= 1;
      rerender();
    }
  }

  // 左からの距離, 幅, 高さ, 床からの高さ of the picked one: checked at once (the field says why not), then saved.
  function commitOpening(key, raw, field) {
    const room = S?.room, id = openSel;
    const now = room && id ? model.storedOpenings(room).find((o) => o.id === id) : null;
    if (!now) return undefined;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    if (v === parseCm(field.shown)) return undefined;
    if (shapeSaves > 0) return T.openingWait;
    const problem = model.openingProblem(room, { ...now, [key]: v });
    if (problem) return problem;
    openMsg = '';
    actions.updateOpening(room.id, id, { [key]: v }).catch((err) => {
      if (err?.code === 'invalid') field.setError(err.message);
      else openingFailed(err);
    }).finally(rerender);
    return undefined;
  }

  // ← → ↑ ↓ of the picked door or window (design 2026-11-18 §2): each press moves it 1 cm as far as it goes (shown at
  // once, model.slidOpening), and 700 ms after the last the move is saved as one change. False when it goes no further.
  let openSteps = null; // { roomId, id, to, timer } while they wait
  function stepOpening(key, delta) {
    const room = S?.room, id = openSel;
    if (!room || !id || !canEdit() || shapeSaves > 0) return false;
    if (openSteps && (openSteps.id !== id || openSteps.roomId !== room.id)) flushOpening();
    const now = model.storedOpenings(room).find((o) => o.id === id); // (where it is shown, steps included)
    if (!now) return false;
    const from = { offset: Math.round(now.offset), sill: Math.round(now.sill) };
    const to = { ...from, [key]: from[key] + delta };
    let shown = null;
    try {
      shown = actions.previewOpening(room.id, id, to);
    } catch (err) {
      openingFailed(err);
      return false;
    }
    if (!shown || (shown.offset === from.offset && shown.sill === from.sill)) {
      openMsg = T.openingStop;
      rerender();
      return false;
    }
    if (openMsg) openMsg = '';
    clearTimeout(openSteps?.timer);
    openSteps = { roomId: room.id, id, to: { offset: shown.offset, sill: shown.sill }, timer: setTimeout(flushOpening, SIZE_SAVE_MS) };
    return true;
  }

  function flushOpening() {
    const st = openSteps;
    if (!st) return null;
    openSteps = null;
    clearTimeout(st.timer);
    const drop = () => {
      // (only the steps' own preview: a grab in 3D started meanwhile keeps its own)
      try { actions.previewOpening(st.roomId, st.id, null, st.to); } catch { /* nothing shown */ }
    };
    return shapesSettled().then(() => actions.updateOpening(st.roomId, st.id, st.to))
      .catch(openingFailed).finally(() => {
        if (!openSteps || openSteps.id !== st.id) drop();
        rerender();
      });
  }

  // A door or window tapped in the 3D view (design 2026-11-18 §2): the shape view opens on its wall with its fields.
  function pickOpening(id) {
    if (!S || S.mode !== 'edit' || !S.room || !canEdit()) return;
    const o = model.placedOpenings(S.room).find((x) => x.id === id);
    if (!o) return;
    if (openSteps && openSteps.id !== id) flushOpening();
    if (S.selection.furnitureId) {
      if (sizeSteps) flushSize();
      actions.selectFurniture(null);
    }
    part = 'room'; // doors and windows are room work (design 2026-11-19)
    shapeOpen = true;
    shapeRoomId = S.room.id;
    shapeSel = { kind: 'wall', id: o.wall };
    shapeMsg = null;
    openSel = id;
    openMsg = '';
    drawing = null;
    pendingReveal = () => shapeView.openEditEl;
    rerender();
  }

  // 開く向き and 吊元 of the picked door.
  function setOpening(patch) {
    const room = S?.room, id = openSel;
    if (!room || !id) return;
    openMsg = '';
    shapesSettled().then(() => actions.updateOpening(room.id, id, patch)).catch(openingFailed).finally(rerender);
  }

  // このドアを消す / この窓を消す: gone at once (one press of 足す brings one back), the focus on the wall's button.
  async function removeOpening() {
    const room = S?.room, id = openSel, sel = shapeSel;
    const p = room && id ? model.placedOpenings(room).find((o) => o.id === id) : null;
    if (!p || openBusy) return;
    openBusy += 1;
    openMsg = '';
    const refocus = focusInShape();
    try {
      await shapesSettled();
      await actions.removeOpening(room.id, id);
      toast(`${model.OPENING_KINDS[p.kind].label}を消しました`, 'success');
      if (openSel === id) openSel = null;
      if (refocus && shapeOpen && sel) pendingFocus = () => shapeView.plan.handle('wall', sel.id) ?? shapeView.plan.root;
    } catch (err) {
      openingFailed(err);
    } finally {
      openBusy -= 1;
      rerender();
    }
  }

  // ひな形から作る: the template over the present bounds; the same shape does nothing; a room with a shape is asked first.
  async function applyTemplate(kind) {
    const t = model.TEMPLATES.find((x) => x.kind === kind);
    if (!t || !S?.room || drawing || tplAsking) return;
    shapeView.tplSay('');
    if (editBlocks((text) => shapeView.tplSay(text))) return;
    const make = () => model.templateOutline(kind, model.outlineBounds(shapeShown()));
    let res = make();
    if (res.error) {
      shapeView.tplSay(res.error);
      return;
    }
    if (model.sameShape(res.outline, shapeShown())) return;
    if (model.isShaped(S.room) || pendingShape) {
      tplAsking = true;
      let ok = false;
      try {
        ok = await ui.confirm({ title: `今の形を「${t.label}」に置き換えますか？`, body: T.replaceBody, confirmLabel: T.replaceOk });
      } finally {
        tplAsking = false;
      }
      if (!ok || !shapeOpen || drawing || S?.room?.id !== shapeRoomId) return;
      res = make();
      if (res.error) {
        shapeView.tplSay(res.error);
        return;
      }
      if (model.sameShape(res.outline, shapeShown())) return;
    }
    const err = reshape(res.outline, { done: () => toast(`${t.label}にしました`, 'success'), say: (text) => shapeView.tplSay(text) });
    if (err) shapeView.tplSay(err);
  }

  // ------------------------------------------------------------------- 描き直す (design 2026-11-05 §7.4)

  // The figure is fixed on the bounds grown by max(100 cm, 25 %) each side while drawing; nothing is saved until the
  // drawing is closed.
  function startDrawing() {
    if (drawing || !shapeOpen || editBlocks()) return;
    const b = model.outlineBounds(shapeShown());
    const mx = Math.max(100, (b.x1 - b.x0) * 0.25), mz = Math.max(100, (b.z1 - b.z0) * 0.25);
    drawing = { points: [], hover: null, frame: { x0: b.x0 - mx, x1: b.x1 + mx, z0: b.z0 - mz, z1: b.z1 + mz }, msg: '', closing: false };
    shapeSel = null;
    shapeMsg = null;
    if (dragShape) {
      shapeView.plan.cancel();
      dragShape = null;
    }
    pendingFocus = () => shapeView.plan.root; // the figure in sight, and the keys (Esc) in the view
    rerender();
  }

  // やめる and Esc: the room keeps its shape.
  function stopDrawing() {
    if (!drawing) return;
    const refocus = focusInShape();
    drawing = null;
    if (refocus) pendingFocus = () => shapeView.drawBtn;
    rerender();
  }

  function undoDrawPoint() {
    if (!drawing || drawing.closing || !drawing.points.length) return;
    drawing.points.pop();
    drawing.msg = '';
    rerender();
  }

  // A drawn corner snaps to the one before it and to the first one (design §7.4, §7.5).
  const drawAnchors = (pts) => (pts.length > 1 ? [pts[pts.length - 1], pts[0]] : pts.slice());

  // The distance from p to the segment ab, and between the segments ab and cd (0 when they cross).
  function toSegment(p, a, b) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (!len) return Math.hypot(p.x - a.x, p.z - a.z);
    const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
    const t = Math.max(0, Math.min(len, (p.x - a.x) * ux + (p.z - a.z) * uz));
    return Math.hypot(p.x - a.x - t * ux, p.z - a.z - t * uz);
  }
  function segmentGap(a, b, c, d) {
    const side = (p, q, r) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
    const d1 = side(a, b, c), d2 = side(a, b, d), d3 = side(c, d, a), d4 = side(c, d, b);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
    return Math.min(toSegment(c, a, b), toSegment(d, a, b), toSegment(a, c, d), toSegment(b, c, d));
  }

  // Why the corner p cannot come next in the drawing, or '': 12 corners already, a wall under 30 cm, or a wall that
  // meets one drawn before it (or folds back onto the last one).
  function drawProblem(pts, p) {
    const { SHAPE_LIMITS: lim, SHAPE_MSG: msg } = model;
    if (pts.length >= lim.cornersMax) return msg.drawMax;
    const n = pts.length, last = pts[n - 1];
    if (!last) return '';
    if (Math.hypot(p.x - last.x, p.z - last.z) < lim.wallMin - 1e-6) return msg.wallShort;
    for (let i = 0; i < n - 2; i += 1) {
      if (segmentGap(pts[i], pts[i + 1], last, p) <= 1e-6) return msg.cross;
    }
    if (n >= 2) {
      const before = pts[n - 2];
      const ux = last.x - before.x, uz = last.z - before.z, vx = p.x - last.x, vz = p.z - last.z;
      if (Math.abs(ux * vz - uz * vx) < 1e-9 && ux * vx + uz * vz < 0) return msg.cross;
    }
    return '';
  }

  function onDrawPoint(raw) {
    const d = drawing;
    if (!d || d.closing || !raw || view !== 'shape') return;
    const pts = d.points;
    const p = model.snapCorner(raw, drawAnchors(pts));
    // Snapped onto the first corner: that closes the shape, as a press near it does.
    if (pts.length >= 3 && p.x === pts[0].x && p.z === pts[0].z) {
      closeDrawing();
      return;
    }
    d.msg = drawProblem(pts, p);
    if (!d.msg) pts.push(p);
    else pendingReveal = () => shapeView.drawMsg;
    d.hover = null;
    rerender();
  }

  // With a mouse: the line from the last corner to the pointer (snapped) and its length.
  function onDrawHover(raw) {
    const d = drawing;
    if (!d || d.closing) return;
    const p = raw && d.points.length ? model.snapCorner(raw, drawAnchors(d.points)) : null;
    if (p?.x === d.hover?.x && p?.z === d.hover?.z) return;
    d.hover = p;
    rerender();
  }

  // The first corner pressed again (3 corners or more): clockwise, checked and saved as any shape; a failed check or
  // やめる in the question leaves the drawing as it is.
  function closeDrawing() {
    const d = drawing;
    if (!d || d.closing || d.points.length < 3) return;
    const outline = [];
    for (const p of model.orientClockwise(d.points)) outline.push({ id: model.newCornerId(outline), x: p.x, z: p.z });
    d.msg = model.editProblem(outline) || '';
    if (d.msg) {
      pendingReveal = () => shapeView.drawMsg;
      rerender();
      return;
    }
    if (model.sameShape(outline, shapeShown())) {
      stopDrawing();
      return;
    }
    d.closing = true;
    d.hover = null;
    const err = reshape(outline, {
      say: (text) => {
        if (drawing !== d) return;
        d.msg = text;
        pendingReveal = () => shapeView.drawMsg;
      },
      end: (ok) => {
        if (drawing !== d) return;
        if (!ok) {
          d.closing = false;
          return;
        }
        if (focusInShape()) pendingFocus = () => shapeView.drawBtn;
        drawing = null;
      },
      done: () => toast(T.drawn, 'success'),
    });
    if (err) {
      d.closing = false;
      d.msg = err;
      pendingReveal = () => shapeView.drawMsg;
    }
    rerender();
  }

  // ------------------------------------------------------------- the room's handles in 3D (design 2026-11-11 §1B)

  // The scene shows the room's handles while the room (or 部屋の形) is on screen and no piece is picked, nothing is
  // being drawn, and the room may be changed.
  const handlesOn = () => editing && part === 'room' && (view === 'room' || view === 'shape') && !drawing && !!S?.room && canEdit();
  // 家具 or 部屋 (design 2026-11-19): kept for the next visit; the page is told, so the 3D view fades the pieces and stops
  // picking them while the room is edited.
  function setPart(next) {
    if (next !== 'room' && next !== 'furniture') return;
    if (next === part) return;
    part = next;
    try { win.localStorage.setItem(PART_KEY, part); } catch { /* blocked storage: a convenience only */ }
    if (part === 'furniture' && view === 'shape') closeShape();
    rerender();
  }
  // What the 3D view is told: the room part while 編集モード shows the room or its shape with no piece picked.
  const partNow = () => (editing && part === 'room' && (view === 'room' || view === 'shape') ? 'room' : 'furniture');
  function syncPart() {
    const p = partNow();
    if (p === partSent) return;
    partSent = p;
    try { onPart?.(p); } catch (err) { console.error('[editor] onPart', err); }
  }

  function syncHandles() {
    syncPart();
    const on = handlesOn();
    if (on === handlesSent) return;
    handlesSent = on;
    if (!on) sceneDrag = null;
    try { onHandles?.(on); } catch (err) { console.error('[editor] onHandles', err); }
  }

  // 辺の数字 (design 2026-11-20): an edge of the room tapped in 3D gets a number field where it was tapped: a wall's
  // foot or top its length (as the 長さ field: the corner at its end moves), a corner's upright its height (as 角の高さ).
  // Enter (or the field left) saves; Esc drops it; an error stays under it.
  let edgeEdit = null; // { kind, id, box, input, err, opened }
  function closeEdgeEdit() {
    const e = edgeEdit;
    edgeEdit = null;
    e?.box.remove();
  }
  function sceneEdgeTap({ kind, id, value, cx, cy } = {}) {
    const room = S?.room;
    closeEdgeEdit();
    if (!room || !canEdit() || !handlesOn() || (kind !== 'wall' && kind !== 'corner')) return;
    const outline = model.roomOutline(room);
    const k = outline.findIndex((c) => c.id === id);
    if (k < 0) return;
    const name = kind === 'wall' ? `壁${k + 1}の長さ（cm）` : `角${k + 1}の高さ（cm）`;
    const input = h('input', { type: 'text', inputmode: 'decimal', enterkeyhint: 'done', autocomplete: 'off', 'aria-label': name });
    const err = h('p', { class: 'ed-plan-lenerr', role: 'alert', hidden: true });
    const box = h('form', { class: 'ed-plan-lenedit ed-edge-edit', 'data-edge': `${kind}:${id}` },
      h('span', { class: 'ed-edge-name', text: kind === 'wall' ? `壁${k + 1}` : `角${k + 1}の高さ` }), input, h('span', { text: 'cm' }), err);
    input.value = String(Math.round(value * 10) / 10);
    const vw = win.innerWidth || 400;
    box.style.left = `${Math.min(Math.max(cx, 110), vw - 110)}px`;
    box.style.top = `${Math.max(cy - 44, 40)}px`;
    doc.body.append(box);
    const e = { kind, id, box, input, err, opened: Date.now() };
    edgeEdit = e;
    const fail = (text) => {
      err.textContent = text;
      show(err, true);
      input.select();
    };
    const save = () => {
      if (edgeEdit !== e) return;
      const now = S?.room;
      if (!now) return closeEdgeEdit();
      const v = parseCm(input.value);
      if (!Number.isFinite(v)) return fail(T.numberOnly);
      if (kind === 'wall') {
        const w = model.wallsOf(model.roomOutline(now)).find((q) => q.id === id);
        if (!w || Math.abs(v - w.length) < 0.05) return closeEdgeEdit();
        const res = model.setWallLength(shapeShown(), id, v);
        const text = res.error || reshape(res.outline, { say: (t) => toast(t, 'error') });
        if (text) return fail(text);
      } else {
        const H = Number(now.height);
        if (v > H) return fail(T.wallHeightOver(model.formatCm(H)));
        if (Math.abs(v - model.cornerTop(now, id)) < 0.05) return closeEdgeEdit();
        if (v < H) {
          const problem = model.cornerHeightProblem(now, id, v);
          if (problem) return fail(problem);
        }
        run(actions.setRoomCornerHeight(now.id, id, v >= H ? null : v)).finally(rerender);
      }
      closeEdgeEdit();
    };
    box.addEventListener('submit', (ev) => {
      ev.preventDefault();
      save();
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        closeEdgeEdit();
      }
    });
    input.addEventListener('blur', (ev) => {
      if (edgeEdit !== e) return;
      // a tap's own after-events just after the field opened do not close it
      if (!ev.relatedTarget && Date.now() - e.opened < 400) {
        input.focus({ preventScroll: true });
        return;
      }
      if (err.hidden) save();
      else closeEdgeEdit();
    });
    input.focus({ preventScroll: true });
    input.select();
  }

  // A handle dragged in 3D: start, move (→ { text, error, room }: the readout, a refusal, the room it would make), end
  // (saved as the figure's edits are: a shape through reshape, which asks first when pieces must move; 天井の高さ as
  // its field; a slope through setRoomSlope), cancel. A shape drag shows in the figure while 部屋の形 is open. Heights
  // stay in their range as they are dragged (the readout says the value they stop at).
  function sceneEdit(change) {
    const room = S?.room;
    if (!change || !room || !handlesOn()) {
      sceneDrag = null;
      return null;
    }
    // a push or a cut waiting (design 2026-11-15) holds the room's shape and ceiling: said, nothing saved
    if (editPending(shapeEdit)) {
      sceneDrag = null;
      if (change.phase === 'end') toast(T.editWaiting, 'error');
      return change.phase === 'move' ? { text: '', error: T.editWaiting, room: null } : null;
    }
    if (sceneDrag && sceneDrag.roomId !== room.id) {
      // the room changed under the drag: dropped, nothing saved into another room
      sceneDrag = null;
      return change.phase === 'move' ? { text: '', error: T.generic, room: null } : null;
    }
    if (change.phase === 'start' || !sceneDrag) {
      const base = shapeShown();
      sceneDrag = { roomId: room.id, room, base, frame: model.outlineBounds(base), shape: null };
      if (change.phase === 'start') return null;
    }
    const d = sceneDrag;
    if (change.phase === 'cancel') {
      sceneDrag = null;
      if (d.shape) rerender();
      return null;
    }
    const res = sceneChange(d, change);
    if (change.phase === 'move') {
      if (res.outline && view === 'shape') {
        d.shape = res.outline;
        rerender();
      }
      return { text: res.text ?? '', error: res.error ?? null, room: res.room ?? null };
    }
    sceneDrag = null;
    if (res.error) toast(res.error, 'error');
    else res.save?.();
    rerender();
    return { text: res.text ?? '', error: res.error ?? null };
  }

  function sceneChange(d, c) {
    const room = d.room;
    const fmt = model.formatCm;
    if (c.kind === 'corner' || c.kind === 'wall') {
      let next;
      let text;
      if (c.kind === 'corner') {
        const x = Number(c.x), z = Number(c.z);
        if (!Number.isFinite(x) || !Number.isFinite(z) || !d.base.some((p) => p.id === c.id)) return { error: T.generic };
        next = draggedOutline(d.base, c.id, { x, z });
      } else {
        const off = Math.round(Number(c.offset));
        if (!Number.isFinite(off) || !d.base.some((p) => p.id === c.id)) return { error: T.generic };
        next = model.moveWall(d.base, c.id, off);
        text = off ? `${off > 0 ? '内側へ' : '外側へ'}${fmt(Math.abs(off))}cm` : '';
      }
      const outline = next.map((p) => ({ id: p.id, x: round6(p.x), z: round6(p.z) }));
      const walls = model.wallsOf(outline);
      const n = outline.length;
      const i = outline.findIndex((p) => p.id === c.id);
      const shown = c.kind === 'corner' ? [walls[(i - 1 + n) % n], walls[i]] : [walls[i]];
      const lengths = shown.map((w) => `壁${w.index + 1} ${fmt(Math.round(w.length * 10) / 10)}cm`).join(' · ');
      text = text ? `${text} · ${lengths}` : lengths;
      const error = model.editProblem(outline) ?? null;
      const slopes = Array.isArray(room.slopes) ? model.slopesAfterReshape(room, outline) : room.slopes;
      return {
        text, error, outline, room: { ...room, outline, slopes, drops: model.dropsAfterReshape(room, outline) },
        save: () => {
          shapeMsg = null;
          const err = reshape(outline, { say: (t) => toast(t, 'error') });
          if (err) toast(err, 'error');
        },
      };
    }
    const outline = model.roomOutline(room);
    const slopes = model.normalizeSlopes(room.slopes, outline) ?? [];
    const H = Number(room.height);
    // a value within half a cm of where it was is where it was (a grab let go without a move saves nothing)
    const near = (value, was) => (Math.abs(value - was) < 0.5 ? was : Math.round(value));
    if (c.kind === 'height') {
      const lo = Math.max(L.roomHeightMin, model.slopeHeightMin(slopes), model.dropHeightMin(dropsOf(room)),
        model.cornerHeightMin(model.normalizeCornerHeights(room.cornerHeights, outline)));
      const v = Math.min(L.roomHeightMax, Math.max(lo, near(Number(c.value), H)));
      if (!Number.isFinite(v)) return { error: T.generic };
      return {
        text: `天井の高さ ${fmt(v)}cm`, room: { ...room, height: v },
        save: () => {
          if (v === H) return;
          const err = commitRoom({ height: v });
          if (err) toast(err, 'error');
        },
      };
    }
    // 角の高さ in 3D (design 2026-11-20): a corner's top dragged up or down; up to the room's height: as high as it
    if (c.kind === 'top') {
      const lim = model.SLOPE_LIMITS;
      const was = model.cornerTop(room, c.id);
      // as high as the room (flat) or at most floor(H − 1), as cornerHeightProblem keeps it
      const raw = Math.max(lim.lowMin, near(Number(c.value), was));
      const v = raw >= H ? H : Math.min(Math.max(lim.lowMin, Math.floor(H - 1)), raw);
      if (!Number.isFinite(v)) return { error: T.generic };
      const others = (model.normalizeCornerHeights(room.cornerHeights, outline) ?? []).filter((x) => x.corner !== c.id);
      const next = { ...room, cornerHeights: v >= H ? others : [...others, { corner: c.id, height: v }] };
      return {
        text: `${T.cornerHeight} ${fmt(v)}cm`, room: next,
        save: () => {
          if (Math.abs(v - was) < 0.05) return;
          run(actions.setRoomCornerHeight(room.id, c.id, v >= H ? null : v)).finally(rerender);
        },
      };
    }
    // この壁の高さ in 3D (design 2026-11-19): a flat wall's top dragged down slopes the ceiling from it, across the room
    if (c.kind === 'low' && !slopes.some((x) => x.wall === c.id)) {
      const lim = model.SLOPE_LIMITS;
      const raw = Math.max(lim.lowMin, near(Number(c.value), H));
      const v = raw >= H ? H : Math.min(Math.max(lim.lowMin, Math.floor(H - 1)), raw);
      if (!Number.isFinite(v)) return { error: T.generic };
      const slope = model.wallHeightSlope(room, c.id, v);
      const next = slope ? { ...room, slopes: [...slopes, { wall: c.id, ...slope }] } : room;
      return {
        text: `${T.wallHeight} ${fmt(v)}cm${slope ? ` · 角度 約${model.slopeAngle(next, { wall: c.id, ...slope })}°` : ''}`, room: next,
        save: () => {
          if (!slope) return;
          run(actions.setRoomSlope(room.id, c.id, slope)).finally(rerender);
        },
      };
    }
    const s = slopes.find((x) => x.wall === c.id);
    if (!s || (c.kind !== 'low' && c.kind !== 'run')) return { error: T.generic };
    const lim = model.SLOPE_LIMITS;
    const raw = near(Number(c.value), s[c.kind]);
    if (!Number.isFinite(raw)) return { error: T.generic };
    // 斜めの幅 dragged stops at the far side of the room, as its handle does (a wider one typed stays while not moved)
    const reach = Math.max(lim.runMin, Math.floor(model.wallReach(outline, c.id)));
    const v = c.kind === 'low' ? Math.min(Math.max(lim.lowMin, Math.floor(H - 1)), Math.max(lim.lowMin, raw))
      : raw === s.run ? s.run : Math.min(lim.runMax, reach, Math.max(lim.runMin, raw));
    const slope = { ...s, [c.kind]: v };
    const next = { ...room, slopes: slopes.map((x) => (x.wall === c.id ? slope : x)) };
    const angle = model.slopeAngle(next, slope);
    return {
      text: `${c.kind === 'low' ? T.slopeLow : T.slopeRun} ${fmt(v)}cm · 角度 約${angle}°`, room: next,
      save: () => {
        if (slope.low === s.low && slope.run === s.run) return;
        run(actions.setRoomSlope(room.id, c.id, { low: slope.low, run: slope.run })).finally(rerender);
      },
    };
  }

  // ------------------------------------------------------------------- saving a shape (design 2026-11-05 §7.6)

  // Every edit of the shape ends here: checked at once (the first problem is returned and nothing is sent), then saved
  // after the saves before it, each from the one before (the figure shows it meanwhile). Pieces that would stick out are
  // named first and moved only on 形を変える; やめる, a refusal (say) or a shape from elsewhere drops this save and those
  // waiting after it, and the figure goes back to the room's shape. end(ok) once settled, then done() when saved.
  function reshape(next, { done = null, say = null, end = null } = {}) {
    const room = S?.room;
    if (!room) return T.generic;
    const outline = next.map((c) => ({ id: c.id, x: round6(c.x), z: round6(c.z) }));
    const problem = model.editProblem(outline);
    if (problem) return problem;
    if (model.sameShape(outline, shapeShown())) return undefined;
    const { stuck } = model.reshapeRoom(room, outline, S.furniture);
    if (stuck) return shapeTooSmall(stuck);
    pendingShape = outline;
    ownShapes.push(outlineKey(outline));
    if (ownShapes.length > 50) ownShapes.splice(0, ownShapes.length - 50);
    shapeSaves += 1;
    const gen = shapeGen;
    shapeQueue = shapeQueue.then(() => saveShape(room.id, outline, gen, { done, say, end }));
    rerender();
    return undefined;
  }

  async function saveShape(roomId, outline, gen, { done, say, end }) {
    let ok = false;
    try {
      if (gen !== shapeGen || S?.room?.id !== roomId) return;
      const { moves, stuck, room: after } = model.reshapeRoom(S.room, outline, S.furniture);
      if (stuck) {
        dropShapes();
        say?.(shapeTooSmall(stuck));
        return;
      }
      const moving = moves.filter(({ f, x, z }) => x !== f.x || z !== f.z);
      // Doors and windows the new walls have no place for are gone (design 2026-11-12 §3), and sloped ceilings the shape
      // takes away (their wall gone, or its line now through the room): asked first, as the moves are.
      const lost = model.reshapeOpenings(S.room, outline).removed;
      const kept = new Set((after?.slopes ?? []).map((v) => v.wall));
      const lostWallSlopes = (model.normalizeSlopes(S.room.slopes, model.roomOutline(S.room)) ?? []).filter((v) => !kept.has(v.wall)).length;
      const keptDrops = new Set((model.dropsAfterReshape(S.room, outline) ?? []).map((d) => d.id));
      const lostDrops = dropsOf(S.room).filter((d) => !keptDrops.has(d.id)).length;
      // lowered corners the shape dents in or takes away go back up with the slopes' words
      const keptCorners = new Set((after?.cornerHeights ?? []).map((v) => v.corner));
      const lostSlopes = lostWallSlopes + (model.normalizeCornerHeights(S.room.cornerHeights, model.roomOutline(S.room)) ?? [])
        .filter((v) => !keptCorners.has(v.corner)).length;
      if (moving.length || lost.length || lostSlopes || lostDrops) {
        const before = outlineKey(model.roomOutline(S.room));
        const names = moving.slice(0, 3).map(({ f }) => `「${nameOf(f)}」`).join('');
        const kinds = lost.slice(0, 3).map((o) => `「${model.OPENING_KINDS[o.kind].label}」`).join('');
        const body = [
          moving.length ? `${names}${moving.length > 3 ? `など${moving.length}個の家具` : ''}が新しい壁からはみ出すため、部屋の内側へ動かします。` : '',
          lost.length ? `${kinds}${lost.length > 3 ? `など${lost.length}個のドア・窓` : ''}が新しい壁に入らないため、なくなります。` : '',
          lostSlopes ? T.slopesLost(lostSlopes) : '',
          lostDrops ? T.dropsLost(lostDrops) : '',
        ].filter(Boolean).join('');
        const yes = await ui.confirm({ title: T.reshapeTitle, body, confirmLabel: T.reshapeOk });
        if (gen !== shapeGen) return;
        // やめる, or the room changed while the question was open: nothing is saved, the figure goes back.
        if (!yes || S?.room?.id !== roomId || outlineKey(model.roomOutline(S.room)) !== before) {
          dropShapes();
          return;
        }
      }
      await actions.setRoomShape(roomId, outline);
      ok = true;
    } catch (err) {
      if (gen === shapeGen) dropShapes();
      if (err?.code === 'invalid' && say) say(err.message);
      else report(err);
    } finally {
      shapeSaves -= 1;
      if (shapeSaves === 0) pendingShape = null;
      try {
        end?.(ok);
        if (ok) done?.();
      } finally {
        rerender();
      }
    }
  }

  // The saves still waiting are dropped and the figure shows the room's shape again.
  function dropShapes() {
    shapeGen += 1;
    pendingShape = null;
  }

  // A shape the room got from elsewhere (another page, another device): shown at once; the pick, a drag, a drawing and
  // the saves still waiting are dropped, so nothing made over the old shape is written over it.
  function shapeFromElsewhere() {
    dropShapes();
    ownShapes = [];
    shapeSel = null;
    shapeMsg = null;
    openSel = null;
    openMsg = '';
    shapeEdit = null;
    knobDrag = null;
    if (dragShape) {
      shapeView.plan.cancel();
      dragShape = null;
    }
    if (drawing) {
      if (doc.activeElement?.closest?.('.ed-shape-drawing')) pendingFocus = () => shapeView.drawBtn;
      shapeView.plan.cancel();
      drawing = null;
    }
  }

  // The room's outline as last seen: one this page sent comes back as it was sent; any other is from elsewhere.
  function watchShape(state) {
    const room = state.room;
    if (!room) return;
    const key = outlineKey(model.roomOutline(room));
    if (room.id !== seenRoom) {
      seenRoom = room.id;
      seenShape = key;
      ownShapes = [];
      return;
    }
    if (key === seenShape) return;
    seenShape = key;
    const i = ownShapes.indexOf(key);
    if (i >= 0) ownShapes.splice(0, i + 1);
    else shapeFromElsewhere();
  }

  // Device back (ui.navigateBack, through ui.setEditorBack) takes the editor's own steps first: from a box on or in
  // another piece to that piece (its row in この中の箱 focused), and the shape view's steps.
  const editorBack = {
    can: () => !destroyed && editing && shapeOpen && view === 'shape' && !S?.selection.furnitureId,
    go: () => {
      if (destroyed || !editing || !S || S.mode !== 'edit' || !canEdit()) return false;
      const f = selectedF();
      if (f) {
        if (!model.supportOf(f, byId())) return false;
        deselect();
        return true;
      }
      if (view !== 'shape' || !shapeOpen) return false;
      shapeBack();
      return true;
    },
  };

  // Tells the history what device back can do now (ui keeps one entry of ours while there is somewhere to go back to).
  function syncBack() {
    const can = editorBack.can();
    if (can === backCan) return;
    backCan = can;
    ui.refreshHistory?.();
  }

  // ------------------------------------------------------------------------------------- catalog

  // 家具をえらぶ (SPEC §13.6) in ui.openPanel: full screen on phones, a large dialog on a PC. A search field and chips
  // (すべて, the catalog sections, マイ家具) filter a grid of cards; a card shows a picture from the 3D view (asked for
  // lazily, a few at a time and never while typing or scrolling; the small front view stands in until then), the
  // name, a note and the size. Choosing a card adds that piece and the catalog closes once it stands in the room
  // (a failed add leaves it open). マイ家具 cards have their own マイ家具から削除 button.
  function createCatalog() {
    const CHIPS = ['all', ...model.CATEGORIES.map((c) => c.key), 'mine'];
    const MAX_LOADS = 2;          // pictures asked for at once (the 3D view draws one per frame)
    const pictures = new Map();   // picture key → data URL; kept between openings
    const near = new Set();       // cards on or near the screen
    const cards = new Set();      // cards made for this opening (no longer watched once a filter drops them)
    let panel = null;
    let els = null;
    let io = null;
    let chosen = 'all';           // the chip picked last
    let shown = 'all';            // the chip on screen: the picked one, unless the words typed find nothing there
    let query = '';
    let adding = '';              // key of the card being added
    let loads = 0;
    let quietUntil = 0;           // no pictures are asked for while typing or scrolling
    let pumpTimer = 0;
    let announceTimer = 0;
    let picturePx = 0;
    let seen = { theme: null, scene: null };

    function remembered() {
      try {
        const v = win.localStorage.getItem(CATALOG_KEY);
        return CHIPS.includes(v) ? v : null;
      } catch {
        return null;
      }
    }
    function remember(v) {
      try { win.localStorage.setItem(CATALOG_KEY, v); } catch { /* blocked storage: a convenience only */ }
    }

    const chipLabel = (k) => (k === 'all' ? T.catalogAll : k === 'mine' ? T.mine : model.CATEGORIES.find((c) => c.key === k)?.label ?? k);
    const words = (q) => String(q ?? '').normalize('NFKC').split(/\s+/).map(model.normalizeText).filter(Boolean);
    const presetEntry = (key) => {
      const p = model.PRESETS[key];
      return { key: `p:${key}`, preset: key, data: presetPiece(key), label: p.label, note: p.note, stamp: '' };
    };
    const templateEntry = (t) => ({
      key: `t:${t.id}`, template: t.id, data: t, label: model.furnitureName(t),
      note: holdsText(t) || (model.PRESETS[t.type]?.label ?? ''), stamp: String(t.updatedAt ?? ''),
    });

    // マイ家具 matching every word typed (name, or the kind of furniture it was made from), newest first.
    function templatesFor(q) {
      const list = [...(S?.templates ?? [])].reverse();
      const ws = words(q);
      if (!ws.length) return list;
      return list.filter((t) => {
        const p = model.PRESETS[t.type];
        const hay = [t.name, p?.label, ...(p?.keywords ?? [])].map((s) => model.normalizeText(s ?? ''));
        return ws.every((w) => hay.some((s) => s.includes(w)));
      });
    }

    function build() {
      const input = h('input', {
        type: 'search', class: 'ed-cat-input', placeholder: T.catalogSearch, 'aria-label': '家具を名前でさがす',
        autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', 'data-autofocus': true,
      });
      const clear = h('button', { type: 'button', class: 'ed-cat-clear', 'aria-label': '入力を消す', title: '入力を消す', hidden: true }, ic('close', 18));
      const search = h('div', { class: 'ed-cat-search', role: 'search' }, ic('search', 18, 'ed-ic ed-cat-search-ic'), input, clear);
      const chips = CHIPS.map((k) => {
        const n = h('span', { class: 'ed-cat-chip-n mono', 'aria-hidden': 'true' });
        const b = h('button', { type: 'button', class: 'ed-cat-chip', 'data-chip': k, 'aria-pressed': 'false' },
          k === 'mine' ? ic('bookmark', 16) : null, h('span', { text: chipLabel(k) }), n);
        return Object.assign(b, { __n: n });
      });
      // a zero-height break before the first place chip: on a PC the places start a second line (design 2026-11-06 §2.3)
      const firstPlace = model.CATEGORIES.find((c) => c.place)?.key;
      const chipRow = h('div', { class: 'ed-cat-chips', role: 'group', 'aria-label': '種類や場所でしぼる' },
        chips.flatMap((b) => (b.dataset.chip === firstPlace ? [h('span', { class: 'ed-cat-chips-break', 'aria-hidden': 'true' }), b] : b)));
      const tools = h('div', { class: 'ed-cat-tools' }, search, chipRow);
      const status = h('p', { class: 'visually-hidden', 'aria-live': 'polite' });
      const groups = h('div', { class: 'ed-cat-groups' });
      const emptyText = h('p', { class: 'ed-emptybox-text' });
      const empty = h('div', { class: 'ed-emptybox ed-cat-empty', hidden: true },
        h('span', { class: 'ed-emptybox-tape', 'aria-hidden': 'true' }), emptyText);
      const body = h('div', { class: 'ed-cat-body' }, status, groups, empty);

      input.addEventListener('input', () => {
        quietUntil = Date.now() + 400;
        setQuery(input.value);
      });
      input.addEventListener('keydown', (e) => {
        if (isComposing(e)) return;
        if (e.key === 'Escape' && input.value) {
          e.preventDefault(); // the first Escape empties the field, the next one closes the catalog
          input.value = '';
          setQuery('');
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (touchFirst()) input.blur();
          else firstCard()?.focus();
        } else if (e.key === 'ArrowDown' && !touchFirst() && firstCard()) {
          e.preventDefault();
          firstCard().focus();
        }
      });
      clear.addEventListener('click', () => {
        input.value = '';
        setQuery('');
        input.focus();
      });
      chipRow.addEventListener('click', (e) => {
        const b = e.target.closest('[data-chip]');
        if (!b || b.disabled) return;
        chosen = b.dataset.chip;
        remember(chosen);
        render();
        if (panel) panel.body.scrollTop = 0;
      });
      body.addEventListener('click', (e) => {
        const del = e.target.closest('[data-delete]');
        if (del) {
          removeTemplate(del.dataset.delete, del);
          return;
        }
        const card = e.target.closest('.ed-preset');
        if (card) choose(card);
      });
      return { input, clear, chips, chipRow, tools, status, groups, empty, emptyText, body };
    }

    function setQuery(value) {
      const before = query.trim();
      query = value;
      show(els.clear, !!value);
      render();
      if (panel && before !== query.trim()) panel.body.scrollTop = 0;
      announce();
    }

    function render() {
      if (!els) return;
      const q = query.trim();
      const hits = q ? model.searchPresets(q) : [...model.PRESET_KEYS];
      const mine = templatesFor(q);
      const inCat = (cat) => hits.filter((k) => model.PRESETS[k].category === cat);
      const counts = { all: hits.length, mine: mine.length };
      for (const c of model.CATEGORIES) counts[c.key] = inCat(c.key).length;
      shown = chosen;
      if (q && !counts[chosen]) shown = counts.all ? 'all' : counts.mine ? 'mine' : chosen;
      for (const b of els.chips) {
        const k = b.dataset.chip;
        const n = counts[k] ?? 0;
        setAttr(b, 'aria-pressed', String(k === shown));
        setText(b.__n, String(n));
        b.disabled = !!q && n === 0 && k !== shown; // nothing to show there for these words
        setAttr(b, 'aria-label', `${chipLabel(k)}（${n}${k === 'mine' ? '個' : '種類'}）`);
      }
      let groups;
      if (shown === 'mine') groups = [{ key: 'mine', title: '', entries: mine.map(templateEntry) }];
      else if (shown === 'all' && !q) {
        groups = model.CATEGORIES.map((c) => ({ key: c.key, title: c.label, entries: inCat(c.key).map(presetEntry) }));
      } else {
        const keys = shown === 'all' ? hits : inCat(shown);
        groups = [{ key: q ? 'hits' : shown, title: '', entries: keys.map(presetEntry) }];
      }
      groups = groups.filter((g) => g.entries.length);
      const total = groups.reduce((s, g) => s + g.entries.length, 0);
      show(els.empty, total === 0);
      if (!total) setText(els.emptyText, q ? T.catalogNone(q) : T.mineEmpty);
      els.body.dataset.chip = shown;
      syncKeyed(els.groups, groups, (g) => g.key, createGroup, updateGroup);
      for (const li of cards) {
        if (els.groups.contains(li)) continue;
        cards.delete(li);
        near.delete(li);
        io?.unobserve(li);
      }
      schedulePump();
    }

    function createGroup() {
      const title = h('span');
      const count = h('span', { class: 'ed-sec-count mono' });
      const head = h('h3', { class: 'ed-cat-group-title' }, title, count);
      const grid = h('ul', { class: 'ed-cat-grid' });
      return Object.assign(h('section', { class: 'ed-cat-group' }, head, grid), { __head: head, __title: title, __count: count, __grid: grid });
    }

    function updateGroup(node, g) {
      show(node.__head, !!g.title);
      setText(node.__title, g.title);
      setText(node.__count, String(g.entries.length));
      syncKeyed(node.__grid, g.entries, (e) => e.key, createCard, updateCard);
    }

    function createCard() {
      const mini = h('span', { class: 'ed-cat-mini' });
      const img = h('img', { class: 'ed-cat-img', alt: '', decoding: 'async', draggable: 'false', hidden: true });
      const spin = h('span', { class: 'ed-cat-busy', hidden: true }, h('span', { class: 'ed-spinner', 'aria-hidden': 'true' }));
      const name = h('span', { class: 'ed-cat-name' });
      const note = h('span', { class: 'ed-cat-note' });
      const dims = h('span', { class: 'ed-cat-dims mono', 'aria-hidden': 'true' });
      const descId = uid('card');
      const desc = h('span', { class: 'visually-hidden', id: descId });
      const card = h('button', { type: 'button', class: 'ed-preset', 'aria-describedby': descId },
        h('span', { class: 'ed-cat-thumb' }, mini, img, spin), h('span', { class: 'ed-cat-text' }, name, note, dims, desc));
      const li = h('li', { class: 'ed-cat-item' }, card);
      img.addEventListener('load', () => li.classList.add('has-pic'));
      img.addEventListener('error', () => {
        li.classList.remove('has-pic');
        img.hidden = true;
      });
      cards.add(li);
      if (io) io.observe(li);
      else if (els && !win.IntersectionObserver) near.add(li);
      return Object.assign(li, { __card: card, __mini: mini, __img: img, __spin: spin, __name: name, __note: note, __dims: dims, __desc: desc, __del: null });
    }

    function updateCard(li, entry) {
      const card = li.__card;
      if (li.__entry?.data !== entry.data) {
        li.__entry = entry;
        li.__pic = null;
        li.__failed = false;
        if (entry.preset) card.dataset.preset = entry.preset;
        else card.dataset.template = entry.template;
        setAttr(card, 'aria-label', `${entry.label}を追加`);
        setText(li.__name, entry.label);
        setText(li.__note, entry.note);
        show(li.__note, !!entry.note);
        const f = entry.data;
        setText(li.__dims, dimsText(model, f));
        setText(li.__desc, `${entry.note ? `${entry.note}。` : ''}幅${model.formatCm(f.width)}・奥行き${model.formatCm(f.depth)}・高さ${model.formatCm(f.height)}cm`);
        li.__mini.replaceChildren(miniFront(model, f));
        if (entry.template) {
          li.__del ??= li.appendChild(h('button', { type: 'button', class: 'ed-cat-del', title: T.mineDelete }, ic('trash', 18)));
          li.__del.dataset.delete = entry.template;
          setAttr(li.__del, 'aria-label', `「${entry.label}」を${T.mineDelete}`);
        }
        const cached = pictures.get(pictureKey(entry));
        if (cached) {
          li.__pic = pictureKey(entry);
          setPicture(li, cached);
        }
      }
      const mine = adding === entry.key;
      li.classList.toggle('is-adding', mine);
      show(li.__spin, mine);
      setAttr(card, 'aria-busy', mine ? 'true' : null);
      setAttr(card, 'aria-disabled', adding || busy ? 'true' : null);
      if (li.__del) li.__del.disabled = !!adding;
    }

    // ------------------------------------------------------------------------------ pictures

    function pictureSize() {
      if (!picturePx && els) {
        const px = els.groups.querySelector('.ed-cat-thumb')?.clientHeight ?? 0;
        if (px > 0) picturePx = clamp(Math.ceil((px * Math.min(2, win.devicePixelRatio || 1)) / 32) * 32, 96, 320);
      }
      return picturePx || 192;
    }
    const pictureKey = (entry) => `${entry.key}|${entry.stamp}|${seen.theme}|${pictureSize()}`;

    function setPicture(li, url) {
      const img = li.__img;
      if (img.getAttribute('src') !== url) img.src = url;
      img.hidden = false;
    }

    function schedulePump() {
      if (!els || pumpTimer) return;
      pumpTimer = setTimeout(() => {
        pumpTimer = 0;
        if (Date.now() < quietUntil) schedulePump();
        else if (typeof win.requestIdleCallback === 'function') win.requestIdleCallback(pump, { timeout: 400 });
        else pump();
      }, Math.max(16, quietUntil - Date.now()));
    }

    // Asks the 3D view for the pictures of the cards on screen that still show their front view, top first.
    // Not while a card is being added: the 3D view is busy with the new piece (a failed add asks again).
    function pump() {
      if (!els || adding) return;
      if (Date.now() < quietUntil) {
        schedulePump();
        return;
      }
      const todo = [...near].filter((li) => li.isConnected && li.__entry && !li.__pic && !li.__failed && !li.__loading);
      todo.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)); // 4: b follows a
      for (const li of todo) {
        if (loads >= MAX_LOADS) break;
        load(li);
      }
    }

    function load(li) {
      const entry = li.__entry;
      const key = pictureKey(entry);
      const cached = pictures.get(key);
      if (cached) {
        li.__pic = key;
        setPicture(li, cached);
        return;
      }
      li.__loading = true;
      loads += 1;
      Promise.resolve(actions.furnitureThumbnail(entry.data, { size: pictureSize() })).catch(() => null).then((url) => {
        loads -= 1;
        li.__loading = false;
        if (url) pictures.set(key, url);
        if (li.__entry === entry && pictureKey(entry) === key) {
          if (url) {
            li.__pic = key;
            setPicture(li, url);
          } else li.__failed = true; // the 3D view is not there yet: tried again when it is
        }
        schedulePump();
      });
    }

    function onSeen(entries) {
      for (const e of entries) {
        if (e.isIntersecting) near.add(e.target);
        else near.delete(e.target);
      }
      schedulePump();
    }

    const onScroll = () => { quietUntil = Math.max(quietUntil, Date.now() + 150); };

    // ------------------------------------------------------------------------------ actions

    function firstCard() {
      return els?.groups.querySelector('.ed-preset') ?? null;
    }

    function announce() {
      clearTimeout(announceTimer);
      announceTimer = setTimeout(() => {
        if (!els) return;
        const n = els.groups.querySelectorAll('.ed-cat-item').length;
        const q = query.trim();
        setText(els.status, q ? (n ? `「${q}」に合う家具 ${n}件` : T.catalogNone(q)) : `${chipLabel(shown)} ${n}件`);
      }, 500);
    }

    async function choose(card) {
      const entry = card.closest('.ed-cat-item')?.__entry;
      if (!entry || adding || busy || !panel) return;
      let byKeys = false;
      try { byKeys = !touchFirst() && card.matches(':focus-visible'); } catch { /* old browser: no keyboard hand-off */ }
      adding = entry.key;
      render();
      const ok = await addFurniture(entry.preset ?? { template: entry.template });
      adding = '';
      if (!ok || !panel) {
        render();
        return;
      }
      // The new piece is open in the editor now; from the keyboard, the focus goes on with it (its name in the title).
      if (byKeys) pendingFocus = () => furnView.root.querySelector('.ed-title-overlay:not([hidden])') ?? backBtn;
      panel.close({ restoreFocus: false });
      rerender();
    }

    async function removeTemplate(id, button) {
      const t = S?.templates.find((x) => x.id === id);
      if (!t || adding) return;
      const name = model.furnitureName(t);
      const ok = await ui.confirm({
        title: `「${name}」をマイ家具から削除しますか？`,
        body: 'マイ家具の一覧から消えます。部屋に置いた家具はそのまま残ります。',
        confirmLabel: '削除する',
        danger: true,
      });
      if (!ok || !els) return;
      const li = button.closest('.ed-cat-item');
      const next = li?.nextElementSibling ?? li?.previousElementSibling ?? null;
      const done = await run(actions.deleteTemplate(id).then(() => true), `マイ家具から「${name}」を削除しました`);
      if (!done || !els) return;
      render();
      const target = next?.isConnected ? next.querySelector('.ed-cat-del') ?? next.querySelector('.ed-preset')
        : els.chips.find((b) => b.dataset.chip === 'mine');
      target?.focus();
    }

    function teardown() {
      io?.disconnect();
      io = null;
      near.clear();
      cards.clear();
      clearTimeout(pumpTimer);
      clearTimeout(announceTimer);
      pumpTimer = 0;
      panel = null;
      els = null;
    }

    function open(cat) {
      if (panel || !S?.room || !canEdit()) return;
      chosen = CHIPS.includes(cat) ? cat : remembered() ?? 'all';
      remember(chosen);
      query = '';
      adding = '';
      picturePx = 0;
      quietUntil = Date.now() + 500; // the catalog shows (and takes the first keys) before any picture is drawn
      seen = { theme: S.theme, scene: S.sceneStatus };
      els = build();
      render();
      panel = ui.openPanel({ title: T.catalog, body: els.body, toolbar: els.tools, onClose: teardown });
      panel.el.classList.add('ed-catalog');
      panel.body.addEventListener('scroll', onScroll, { passive: true });
      const items = els.groups.querySelectorAll('.ed-cat-item');
      if (typeof win.IntersectionObserver === 'function') {
        io = new win.IntersectionObserver(onSeen, { root: panel.body, rootMargin: '200px 0px' });
        for (const li of items) io.observe(li);
      } else {
        for (const li of items) near.add(li);
        schedulePump();
      }
      // The chip it opened at, in view in a row that scrolls sideways (phones).
      const on = els.chips.find((b) => b.dataset.chip === shown);
      if (on) els.chipRow.scrollLeft = Math.max(0, on.offsetLeft - (els.chipRow.clientWidth - on.offsetWidth) / 2);
      announce();
    }

    return {
      open,
      isOpen: () => !!panel,
      update(state) {
        if (!panel || !els) return;
        if (state.mode !== 'edit' || !canEdit() || !state.room) {
          panel.close({ restoreFocus: false });
          return;
        }
        if (seen.theme !== state.theme || seen.scene !== state.sceneStatus) {
          // Pictures follow the theme; ones the 3D view could not draw yet are asked for again.
          seen = { theme: state.theme, scene: state.sceneStatus };
          for (const li of els.groups.querySelectorAll('.ed-cat-item')) {
            li.__pic = null;
            li.__failed = false;
          }
        }
        if (changed(els.body, [state.templates, busy, seen])) render();
      },
    };
  }

  // ------------------------------------------------------------------------------- furniture view

  function createFurnitureView() {
    const title = createTitle(T.pickFurniture, (id) => actions.selectFurniture(id));
    const subType = h('span');
    const subDims = h('span', { class: 'mono' });
    const subCount = h('span', { class: 'ed-sub-count' });
    const sub = h('p', { class: 'ed-sub' }, subType, h('span', { class: 'ed-sub-sep', 'aria-hidden': 'true', text: '·' }), subDims, subCount);
    const dupBtn = btn('ed-btn-secondary ed-btn-sm', 'copy', T.duplicate, { 'data-act': 'duplicate' });
    const delBtn = btn('ed-btn-secondary ed-btn-sm ed-btn-danger-text', 'trash', T.remove, { 'data-act': 'delete' });
    const saveBtn = btn('ed-btn-secondary ed-btn-sm', 'bookmark', T.saveTemplate, { 'data-act': 'save-template' });
    const head = h('header', { class: 'ed-head' }, title.root, sub, h('div', { class: 'ed-head-actions' }, saveBtn, dupBtn, delBtn));
    dupBtn.addEventListener('click', () => duplicate());
    delBtn.addEventListener('click', () => deleteFlow());
    saveBtn.addEventListener('click', (e) => { if (e.detail < 2) saveTemplate(); }); // a double click saves once

    // Each part carries its leading separator; CSS clips the one that starts a line (see .ed-hint-list).
    // The text stays exactly T.kbdHint (T.kbdHintTop while the piece rests on another one, T.kbdHintCell while it stands
    // in a compartment).
    const hintParts = (text) => {
      const pieces = text.split(/(\s?·\s?)/);
      const parts = [];
      for (let i = 0; i < pieces.length; i += 2) {
        parts.push(h('span', { class: 'ed-hint-part' },
          h('span', { class: 'ed-hint-sep', 'aria-hidden': 'true', text: pieces[i - 1] ?? '' }), pieces[i]));
      }
      return parts;
    };
    const hintList = h('span', { class: 'ed-hint-list' }, hintParts(T.kbdHint));
    const hintTouch = h('span', { class: 'ed-hint-touch', text: T.touchHint });
    const hint = h('p', { class: 'ed-hint' }, ic('move', 18), h('span', { class: 'ed-hint-kbd' }, hintList), hintTouch);
    const HINTS = {
      floor: [T.kbdHint, T.touchHint], top: [T.kbdHintTop, T.touchHintTop], cell: [T.kbdHintCell, T.touchHintCell],
      wall: [T.wallHint, T.wallHint],
    };
    let hintPlace = 'floor';
    const setHint = (place) => {
      if (place === hintPlace) return;
      hintPlace = place;
      hintList.replaceChildren(...hintParts(HINTS[place][0]));
      setText(hintTouch, HINTS[place][1]);
    };

    const nameField = createField({ label: T.name, maxLength: L.nameMax, onCommit: (raw) => commitF({ name: raw }) });
    const dimField = (label, key) => {
      const field = createField({
        label, unit: 'cm', number: true,
        onCommit: (raw) => commitF({ [key]: parseCm(raw) }, field),
        onDraft: (raw) => setDraft(raw == null ? null : { [key]: parseCm(raw) }),
      });
      return field;
    };
    const wField = dimField('幅', 'width');
    const dField = dimField('奥行き', 'depth');
    const hField = dimField('高さ', 'height');
    // (design 2026-11-15 §1) each size in a row, [−] its field [+]: a press steps 1 cm, held down it keeps stepping
    for (const [field, key, name] of [[wField, 'width', '幅'], [dField, 'depth', '奥行き'], [hField, 'height', '高さ']]) {
      field.root.classList.add('ed-size-row');
      const box = field.root.querySelector('.ed-inputbox');
      const ctl = h('div', { class: 'ed-size-ctl', 'data-sheet-nodrag': '' });
      field.root.replaceChild(ctl, box);
      const mk = (delta, icon, words) => {
        const b = h('button', { type: 'button', class: 'ed-step ed-size-step', 'data-size-step': `${key}:${delta}`, 'aria-label': `${name}を${words}`, title: `${name}を${words}` }, ic(icon, 18));
        holdRepeat(b, () => stepSize(key, delta, field));
        return b;
      };
      ctl.append(mk(-1, 'minus', '1cm小さく'), box, mk(1, 'plus', '1cm大きく'));
    }
    // "Moved back inside the room" spans both position fields, so it gets its own full-width line.
    const posNote = h('p', { class: 'ed-msg is-note', hidden: true });
    const sayPos = (text) => {
      clearTimeout(posNote.__t);
      setText(posNote, text || '');
      show(posNote, !!text);
      if (text) posNote.__t = setTimeout(() => show(posNote, false), NOTE_MS);
    };
    const gapField = (label, side) => createField({
      label, unit: 'cm', number: true, onCommit: (raw) => commitGap(side, raw), onDraft: (raw) => { if (raw != null) sayPos(''); },
    });
    const leftField = gapField('左の壁から', 'left');
    const backField = gapField('奥の壁から', 'back');
    // How high a wall piece (or any piece resting on nothing above the floor) hangs: its bottom above the floor.
    const yField = createField({ label: T.floorHeight, unit: 'cm', number: true, onCommit: (raw) => commitY(raw, yField) });
    const gapsNote = h('p', { class: 'ed-readout' });
    // A piece with 床からの高さ (hanging, or resting on nothing above the floor) can also be moved up or down out of the way.
    const overlapText = h('span', { text: T.overlapFloor });
    const overlapNote = h('p', { class: 'ed-warn', hidden: true }, ic('alert', 16), overlapText);
    // In the way of a door that opens into the room (design 2026-11-12): the piece may stand there, and is told.
    // (a 片引き戸's leaf runs along the wall: design 2026-11-15 §2)
    const swingText = h('span', { text: T.inSwing });
    const swingNote = h('p', { class: 'ed-warn', 'data-note': 'swing', hidden: true }, ic('alert', 16), swingText);
    // Under a sloped ceiling: its top above the ceiling over it (told, never refused: design 2026-11-11 §1).
    const slopeText = h('span');
    const slopeNote = h('p', { class: 'ed-warn', 'data-note': 'slope', hidden: true }, ic('alert', 16), slopeText);
    // On the floor, on the top of another piece of the room or in one of its compartments.
    const placeSel = createSelect({ label: T.place, onChange: (v) => placeOn(v) });
    placeSel.root.classList.add('ed-place');
    const placeHelp = h('p', { class: 'ed-msg is-note', id: uid('help'), text: T.placeHelp });
    placeSel.select.setAttribute('aria-describedby', placeHelp.id);
    placeSel.root.append(placeHelp);

    const rotMinus = btn('ed-btn-secondary ed-rot-btn', 'rotate', '−90°', { 'aria-label': '−90°回す', 'data-act': 'rot-minus' });
    const rotPlus = btn('ed-btn-secondary ed-rot-btn', null, '+90°', { 'aria-label': '+90°回す', 'data-act': 'rot-plus' });
    rotPlus.prepend(ic('rotate', 18, 'ed-ic is-flipped'));
    rotMinus.addEventListener('click', () => rotate(-90));
    rotPlus.addEventListener('click', () => rotate(90));
    // The angle as a number between −90° and +90° (design 2026-11-05 §7.9): named by aria-label, as its own label
    // would read 向き（°） and say 向き twice. Its message, the facing and 壁に沿わせる go under the row.
    const angleField = createField({ label: T.rotation, unit: '°', number: true, onCommit: (raw) => commitAngle(raw, angleField) });
    angleField.input.setAttribute('aria-label', T.rotationField);
    const angleBox = angleField.root.querySelector('.ed-inputbox');
    const angleMsg = angleField.root.querySelector('.ed-msg');
    const rotFacing = h('output', { class: 'ed-rot-val', 'aria-live': 'polite' });
    const alignBtn = btn('ed-btn-secondary ed-align', null, T.align, { 'data-act': 'align' });
    alignBtn.prepend(h('span', { class: 'ed-ic', 'aria-hidden': 'true', html: ALIGN_ICON }));
    alignBtn.addEventListener('click', () => alignToWall());
    const rotLabelId = uid('rot');
    const rotation = h('div', { class: 'ed-field' }, h('span', { class: 'ed-label', id: rotLabelId, text: T.rotation }),
      h('div', { class: 'ed-rot', role: 'group', 'aria-labelledby': rotLabelId }, rotMinus, angleBox, rotPlus),
      angleMsg, rotFacing, h('div', { class: 'ed-actions ed-align-row' }, alignBtn));

    const colorLabelId = uid('color');
    const swatches = h('div', { class: 'ed-swatches', role: 'group', 'aria-labelledby': colorLabelId });
    for (const s of model.COLOR_SWATCHES) {
      const b = h('button', { type: 'button', class: 'ed-swatch', 'data-color': s.color, 'aria-label': s.label, title: s.label, 'aria-pressed': 'false' });
      b.style.setProperty('--sw', s.color);
      swatches.append(b);
    }
    const colorInput = h('input', { type: 'color', class: 'ed-color-input', 'aria-label': T.customColor });
    const custom = h('label', { class: 'ed-swatch ed-swatch-custom', title: T.customColor }, colorInput, ic('plus', 16));
    swatches.append(custom);
    swatches.addEventListener('click', (e) => {
      const b = e.target.closest('[data-color]');
      if (b) commitColor(b.dataset.color);
    });
    colorInput.addEventListener('input', () => setDraft({ color: colorInput.value }));
    colorInput.addEventListener('change', () => {
      setDraft(null);
      commitColor(colorInput.value);
    });
    colorInput.addEventListener('blur', () => setDraft(null));
    const color = h('div', { class: 'ed-field' }, h('span', { class: 'ed-label', id: colorLabelId, text: T.color }), swatches);

    const posTitle = h('h3', { class: 'ed-sec-title', text: T.position });
    // サイズ comes first, right under the head (design 2026-11-15 §1): at half height the phone's sheet shows it
    const sizeSec = h('section', { class: 'ed-sec ed-size' },
      h('div', { class: 'ed-group' }, h('h3', { class: 'ed-sec-title', text: T.size }),
        h('div', { class: 'ed-size-rows' }, wField.root, dField.root, hField.root)));
    const basics = h('section', { class: 'ed-sec ed-basics' },
      nameField.root,
      h('div', { class: 'ed-group' }, posTitle,
        h('div', { class: 'ed-grid2' }, leftField.root, backField.root, yField.root), posNote, gapsNote, overlapNote, swingNote, slopeNote, placeSel.root),
      rotation, color);

    // この中の箱 (design 2026-11-05 §7.9): what rests on this piece's top, then in each of its compartments in order; a
    // row opens that box. The rows look like この部屋の家具's but are no part of it (no data-fid, not in .ed-flist).
    const boxesTitle = doc.createTextNode(T.boxesIn);
    const boxesCount = h('span', { class: 'ed-sec-count' });
    const boxList = h('ul', { class: 'ed-blist' });
    const boxes = h('section', { class: 'ed-sec ed-boxes', hidden: true }, h('h3', { class: 'ed-sec-title' }, boxesTitle, boxesCount), boxList);
    boxList.addEventListener('click', (e) => {
      const b = e.target.closest('[data-box]');
      if (b) actions.selectFurniture(b.dataset.box);
    });
    const boxRow = () => {
      const mini = h('span', { class: 'ed-frow-mini' });
      const name = h('span', { class: 'ed-frow-name' });
      const place = h('span', { class: 'ed-brow-place' });
      const dims = h('span', { class: 'mono' });
      const count = h('span', { class: 'ed-frow-count' });
      const b = h('button', { type: 'button', class: 'ed-frow ed-brow' },
        mini, h('span', { class: 'ed-frow-text' }, name, h('span', { class: 'ed-frow-dims' }, place, ' · ', dims)), count,
        ic('chevron', 18, 'ed-ic ed-frow-chev'));
      return Object.assign(h('li', null, b), { __b: b, __mini: mini, __name: name, __place: place, __dims: dims, __count: count });
    };
    const updateBoxRow = (li, { f, place }, state) => {
      const n = state.itemCounts[f.id]?._total ?? 0;
      if (!changed(li, [f, place, n])) return;
      const dims = model.formatDims(f);
      li.__b.dataset.box = f.id;
      li.__mini.replaceChildren(miniFront(model, f));
      setText(li.__name, nameOf(f));
      setText(li.__place, place);
      setText(li.__dims, dims);
      setText(li.__count, `${n}個`);
      li.__count.classList.toggle('is-zero', n === 0);
      setAttr(li.__b, 'aria-label', `${nameOf(f)}、${place}、${dims}、物${n}個`);
    };
    const clearBoxes = () => {
      if (boxList.firstChild) boxList.replaceChildren();
      boxList.__deps = null;
      show(boxes, false);
    };

    const parts = createPartsEditor();
    const bedParts = createBedPartsEditor();
    const vanityParts = createVanityPartsEditor();

    // この上に置く: the presets that go on top of things (boxes, baskets), put straight onto this piece. この中に置く: the
    // same, put into the compartment picked in 段 (the first one at first; each piece keeps its pick while the editor
    // lives, so a second box goes where the first one went).
    const topKeys = model.PRESET_KEYS.filter((key) => model.placesOnTop(key));
    const presetGrid = (inCell) => {
      const grid = h('div', { class: 'ed-presets' });
      for (const key of topKeys) {
        grid.append(h('button', { type: 'button', class: 'ed-preset', 'data-preset': key },
          h('span', { class: 'ed-preset-mini' }, miniFront(model, model.createFurniture(key))),
          h('span', { class: 'ed-preset-label', text: model.PRESETS[key].label })));
      }
      grid.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-preset]');
        const f = selectedF();
        if (!b || isOff(b) || !f) return;
        const cell = inCell ? model.holdingCells(f).find((c) => c.id === cellSel.select.value) : null;
        if (inCell && !cell) return;
        let byKeys = false;
        try { byKeys = !touchFirst() && b.matches(':focus-visible'); } catch { /* old browser: no keyboard hand-off */ }
        // The new box is open in the editor now, where nothing goes on top or in: from the keyboard, the focus goes on
        // with it
        if (await addFurniture(b.dataset.preset, f, cell) && byKeys) {
          pendingFocus = () => rootEl.querySelector('.ed-title-overlay:not([hidden])') ?? backBtn;
          rerender();
        }
      });
      return grid;
    };
    const topGrid = presetGrid(false);
    const onTop = section(T.putOnTop, topGrid);
    const cellPicks = new Map(); // piece id → the cell id picked in 段
    const cellSel = createSelect({
      label: T.insideCell,
      onChange: (v) => {
        const f = selectedF();
        if (f) cellPicks.set(f.id, v);
        rerender();
      },
    });
    const insideGrid = presetGrid(true);
    const inside = section(T.putInside, cellSel.root, insideGrid);

    const layout = createLayoutEditor();
    const loading = h('p', { class: 'ed-loading', hidden: true }, h('span', { class: 'ed-spinner', 'aria-hidden': 'true' }), T.loadingPiece);
    const rootEl = h('div', { class: 'ed-view ed-furnview', hidden: true },
      head, sizeSec, hint, basics, boxes, onTop, inside, parts.root, bedParts.root, vanityParts.root, layout.root, loading);

    const fields = [nameField, wField, dField, hField, leftField, backField, yField, angleField];
    let fid = null;
    const setLabel = (field, text) => {
      const node = field.labelEl.firstChild;
      if (node.nodeValue !== text) node.nodeValue = text;
    };

    return {
      root: rootEl,
      layout,
      parts,
      bedParts,
      vanityParts,
      sayPos,
      boxRow: (id) => boxList.querySelector(`[data-box="${CSS.escape(id)}"]`),
      clearBoxes,
      // How far a piece hanging above the floor came down to fit under the ceiling (a new height).
      sayY: (text) => yField.setNote(text),
      get fid() { return fid; },
      update(state, f) {
        show(loading, !f);
        for (const n of [head, sizeSec, hint, basics, layout.root]) show(n, !!f);
        const holds = !!f && topKeys.length > 0 && model.canHold(f, state.room);
        show(onTop, holds);
        const cells = f && topKeys.length > 0 ? model.holdingCells(f) : [];
        show(inside, cells.length > 0);
        if (!f) {
          show(parts.root, false);
          show(bedParts.root, false);
          show(vanityParts.root, false);
          clearBoxes();
          return;
        }
        const fresh = f.id !== fid;
        if (fresh) {
          fid = f.id;
          draft = null;
          sayPos(''); // a note about where the last piece was kept is not about this one
          layout.reset();
          parts.reset();
          bedParts.reset();
          vanityParts.reset();
        }
        setOff(dupBtn, busy > 0);         // duplicate() and saveTemplate() ignore presses meanwhile
        setOff(saveBtn, savingTemplate);
        setAttr(saveBtn, 'aria-busy', savingTemplate ? 'true' : null);
        if (holds) {
          for (const b of topGrid.children) {
            setOff(b, busy > 0);
            setAttr(b, 'aria-label', `${model.PRESETS[b.dataset.preset].label}を「${nameOf(f)}」の上に置く`);
          }
        }
        if (cells.length) {
          setOptions(cellSel.select, cells.map((c) => ({ value: c.id, label: c.label })));
          const cell = cells.find((c) => c.id === cellPicks.get(f.id)) ?? cells[0];
          setValue(cellSel.select, cell.id);
          for (const b of insideGrid.children) {
            setOff(b, busy > 0);
            setAttr(b, 'aria-label', `${model.PRESETS[b.dataset.preset].label}を「${nameOf(f)}」の「${cell.label}」に置く`);
          }
        }
        if (changed(head, [f, state.roomFurniture, state.itemCounts[f.id], epoch])) {
          title.set(nameOf(f), model.orderBySupport(state.roomFurniture, byId()).map((x) => ({ value: x.id, label: titleOf(x) })), f.id);
          const type = typeLabel(f);
          setText(subType, type);
          show(subType, type !== nameOf(f) && !nameOf(f).startsWith(type));
          show(subType.nextSibling, !subType.hidden);
          setText(subDims, model.formatDims(f));
          const n = state.itemCounts[f.id]?._total ?? 0;
          setText(subCount, n ? `物 ${n}個` : '');
          show(subCount, n > 0);
        }
        if (changed(basics, [f, state.room, state.roomFurniture, epoch]) || fresh) {
          const force = fresh;
          nameField.sync(f.name ?? '', { force });
          wField.sync(model.formatCm(f.width), { force });
          dField.sync(model.formatCm(f.depth), { force });
          hField.sync(model.formatCm(f.height), { force });
          // In a room that is no rectangle, 位置 is measured from the room's edges (its bounds), not from walls.
          const rect = !state.room || model.isRectRoom(state.room);
          setText(posTitle, rect ? T.position : T.positionShaped);
          setLabel(leftField, rect ? '左の壁から' : '部屋の左端から');
          setLabel(backField, rect ? '奥の壁から' : '奥の端から');
          const g = gaps(f, state.room);
          leftField.sync(g ? model.formatCm(g.left) : '', { force });
          backField.sync(g ? model.formatCm(g.back) : '', { force });
          const right = g ? model.formatCm(g.right) : '', front = g ? model.formatCm(g.front) : '';
          setText(gapsNote, !g ? '' : rect ? `右の壁まで ${right} cm · 手前の壁まで ${front} cm` : `右端まで ${right} cm · 手前の端まで ${front} cm`);
          show(overlapNote, state.roomFurniture.some((o) => model.conflicts(f, o, byId())));
          const blocked = model.swingBlocked(f, state.room, byId());
          show(swingNote, !!blocked);
          if (blocked) setText(swingText, blocked.kind === 'singleSlide' ? T.inSlide : T.inSwing);
          const hit = !!state.room && model.shapedCeiling(state.room) && model.hitsCeiling(f, state.room, byId());
          show(slopeNote, hit);
          if (hit) {
            // (the sloped ceiling's words when it is in the way without the 下がり天井 boxes too)
            const bySlope = (model.roomSlopes(state.room).length > 0 || model.roomCornerPlanes(state.room).length > 0)
              && model.hitsCeiling(f, { ...state.room, drops: [] }, byId());
            setText(slopeText, `${bySlope ? '斜めの天井' : '下がり天井'}にぶつかっています（ここの天井の高さは${model.formatCm(Math.round(model.ceilingOver(state.room, f) * 10) / 10)}cm）。`);
          }
          const support = model.supportOf(f, byId());
          const home = model.cellOf(f, byId());
          // 床からの高さ for a wall piece and for any piece resting on nothing above the floor. A wall piece goes onto
          // nothing and into nothing: no 置き場所 (unless something left it on another piece: then the floor is its way back).
          const wall = !support && model.isWallPiece(f);
          const floating = !support && (wall || f.y > 0);
          setText(overlapText, floating ? (rect ? T.overlapFloating : T.overlapFloatingShaped) : (rect ? T.overlapFloor : T.overlapFloorShaped));
          show(yField.root, floating);
          yField.sync(floating ? model.formatCm(f.y > 0 ? f.y : 0) : '', { force });
          show(placeSel.root, !wall);
          setHint(home ? 'cell' : support ? 'top' : wall ? 'wall' : 'floor');
          // 置き場所: the floor, then for each other piece its top (when it can take something, or holds this one) and
          // each of its compartments that boxes can stand in; the value is model.placeKey.
          setText(placeHelp, home ? T.placeHelpCell : T.placeHelp);
          const here = model.placeKey(f, byId());
          const places = [{ value: '', label: T.placeFloor }];
          for (const o of model.orderBySupport(state.roomFurniture, byId())) {
            if (o.id === f.id) continue;
            if (here === o.id || model.canHold(o, state.room)) places.push({ value: o.id, label: `${nameOf(o)}の上` });
            for (const c of model.holdingCells(o)) places.push({ value: `${o.id}|${c.id}`, label: `${nameOf(o)}${model.SEP}${c.label}` });
          }
          setOptions(placeSel.select, places);
          setValue(placeSel.select, here);
          const deg = model.normalizeDeg(f.rotation);
          angleField.sync(model.formatCm(deg), { force });
          setText(rotFacing, FACING[deg] ?? T.slanted);
          // 壁に沿わせる for every piece resting on nothing: on the floor, on a wall, lifted (D2).
          show(alignBtn.parentNode, !support);
          const current = safeColor(f.color);
          let matched = false;
          for (const b of swatches.querySelectorAll('[data-color]')) {
            const on = b.dataset.color.toLowerCase() === current;
            matched ||= on;
            setAttr(b, 'aria-pressed', String(on));
          }
          const isCustom = !!current && !matched;
          custom.classList.toggle('is-on', isCustom);
          if (isCustom) custom.style.setProperty('--sw', current);
          else custom.style.removeProperty('--sw');
          if (doc.activeElement !== colorInput && current) colorInput.value = current;
        }
        if (changed(boxList, [f, state.furniture, state.itemCounts])) {
          // On the top first (list order), then each compartment in order with what stands in it.
          const rows = model.topChildrenOf(f, state.furniture).map((c) => ({ f: c, place: T.onTheTop }));
          const onTopN = rows.length;
          for (const cell of model.holdingCells(f)) {
            for (const c of model.cellChildrenOf(f, cell.id, state.furniture)) rows.push({ f: c, place: cell.label });
          }
          show(boxes, rows.length > 0);
          if (boxesTitle.nodeValue !== (onTopN === rows.length ? T.boxesTop : onTopN ? T.boxesBoth : T.boxesIn)) {
            boxesTitle.nodeValue = onTopN === rows.length ? T.boxesTop : onTopN ? T.boxesBoth : T.boxesIn;
          }
          setText(boxesCount, String(rows.length));
          syncKeyed(boxList, rows, (r) => r.f.id, boxRow, (li, r) => updateBoxRow(li, r, state));
        }
        parts.update(state, f, fresh);
        bedParts.update(state, f, fresh);
        vanityParts.update(state, f, fresh);
        layout.update(state, f, fresh);
      },
      forget() {
        fid = null;
        sayPos('');
        clearBoxes();
        for (const fl of fields) fl.sync('', { force: true });
      },
    };
  }

  // Position as distances from the left and back walls: how people measure a real room (from the edges of its bounds
  // in a room that is no rectangle).
  function gaps(f, room) {
    return room ? model.roomGaps(f, room) : null;
  }

  // Why one change to piece f cannot go, or null: only errors this change causes are blamed on it.
  function checkF(f, patch) {
    const next = { ...f, ...patch };
    const before = new Set(model.validateFurniture(f));
    const errors = model.validateFurniture(next).filter((e) => !before.has(e));
    if (errors.length) return errors[0];
    const room = S.room;
    // On another piece's top a new size has to stay on that top and below the ceiling, in a compartment inside that
    // compartment (a new name always goes).
    const support = model.supportOf(f, byId());
    const home = model.cellOf(f, byId());
    const resized = ['width', 'depth', 'height'].some((k) => k in patch && next[k] !== f[k]);
    let problem = null;
    if (support && resized) {
      problem = home ? model.cellPlacementProblem(next, support, home, S.furniture)
        : model.placementProblem(next, support, room, S.furniture);
    }
    if (problem) return problem;
    if (!support && room && !model.fitsRoom(next, room) && model.fitsRoom(f, room)) {
      if (!model.isRectRoom(room)) return T.sizeShaped;
      return `部屋（横幅${model.formatCm(room.width)}cm・奥行き${model.formatCm(room.depth)}cm）に収まらない大きさです`;
    }
    return null;
  }

  // Validates one change against the whole record and saves it.
  function commitF(patch, field) {
    if (sizeSteps) flushSize();
    const f = selectedF();
    if (!f) return T.missing;
    const next = { ...f, ...patch };
    const problem = checkF(f, patch);
    if (problem) return problem;
    const room = S.room;
    run(actions.updateFurniture(f.id, patch)).finally(rerender);
    if ('height' in patch && room) {
      const { high, lowered } = ceilingNotes(f, next, room);
      if (high) queueMicrotask(() => field?.setNote(high));
      if (lowered) queueMicrotask(() => furnView.sayY(lowered));
    }
    return undefined;
  }

  // − / + of サイズ (design 2026-11-15 §1): each step is checked as a typed size would be and shown at once (the
  // field, the 3D view, the front view: actions.previewFurniture); SIZE_SAVE_MS after the last one the steps are saved
  // as one change (commitF). A refused step says why on the field and stops a held button.
  const SIZE_SAVE_MS = 700;
  let sizeSteps = null; // { fid, base (the piece before the steps), patch, fields (by key), last, timer } while they wait

  function stepSize(key, delta, field) {
    if (!canEdit()) return false;
    let f = selectedF();
    if (!f) return false;
    if (sizeSteps && sizeSteps.fid !== f.id) flushSize();
    if (field.dirty) {
      // a size typed and not saved yet goes first; the step starts from it
      field.commit();
      if (field.error) return false;
      f = selectedF();
      if (!f) return false;
    }
    const patch = { ...(sizeSteps?.patch ?? {}) };
    patch[key] = Math.round(((patch[key] ?? f[key]) + delta) * 10) / 10;
    const stored = { ...f, ...Object.fromEntries(Object.keys(patch).map((k) => [k, (sizeSteps?.base ?? f)[k]])) };
    const problem = checkF(stored, patch);
    if (problem) {
      field.setError(problem);
      return false;
    }
    if (field.error) field.setError('');
    clearTimeout(sizeSteps?.timer);
    const fields = { ...(sizeSteps?.fields ?? {}), [key]: field };
    sizeSteps = { fid: f.id, base: sizeSteps?.base ?? f, patch, fields, last: field, timer: setTimeout(flushSize, SIZE_SAVE_MS) };
    try {
      actions.previewFurniture(f.id, patch);
    } catch (err) {
      clearTimeout(sizeSteps.timer);
      sizeSteps = null;
      try {
        actions.previewFurniture(f.id, null);
      } catch { /* nothing shown */ }
      report(err);
      return false;
    }
    return true;
  }

  // Saves the steps waiting (one change), and drops the preview.
  function flushSize() {
    const st = sizeSteps;
    if (!st) return;
    sizeSteps = null;
    clearTimeout(st.timer);
    try {
      actions.previewFurniture(st.fid, null);
    } catch { /* nothing shown */ }
    const f = S?.furniture?.find((x) => x.id === st.fid);
    if (!f) return;
    // only the sizes nobody wrote since the first step (a 宮棚 or a desk part turned on meanwhile wrote its own)
    const patch = Object.fromEntries(Object.entries(st.patch).filter(([k, v]) => f[k] !== v && f[k] === st.base[k]));
    if (!Object.keys(patch).length) return;
    if (selectedF()?.id !== st.fid || !canEdit()) {
      run(actions.updateFurniture(st.fid, patch)).finally(rerender);
      return;
    }
    // (the height's field takes the ceiling's note)
    const field = 'height' in patch ? st.fields.height : st.last;
    const err = commitF(patch, field);
    if (err) field.setError(err);
  }

  // After a new height (`after`): whether the piece is higher than the ceiling, from its bottom (y + height; a piece
  // resting on nothing comes down to fit first, as updateFurniture puts it), and how far such a piece came down.
  function ceilingNotes(f, after, room) {
    if (!room) return { high: '', lowered: '' };
    const floating = !model.supportOf(f, byId()) && f.y > 0;
    const y = floating ? model.clampY(after, room, f.y) : 0;
    return {
      high: y + after.height > room.height ? `天井（${model.formatCm(room.height)}cm）より高くなっています` : '',
      lowered: floating && y < f.y - 0.05 ? `天井に収まるように、床からの高さを${model.formatCm(y)}cmにしました` : '',
    };
  }

  function commitGap(side, raw) {
    const f = selectedF();
    const room = S?.room;
    if (!f || !room) return T.missing;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    const g = gaps(f, room);
    const x = side === 'left' ? round1(f.x + (v - g.left)) : f.x;
    const z = side === 'back' ? round1(f.z + (v - g.back)) : f.z;
    // A piece on another one's top stays on that top, one in a compartment in that compartment, and goes to the nearest
    // free spot there when another piece is in the way, as moveFurniture puts it (null: no spot, it refuses).
    const support = model.supportOf(f, byId());
    const home = model.cellOf(f, byId());
    let p;
    if (home) p = model.findSpotInCell(S.furniture, support, home, f, model.clampInCell(f, support, home, x, z));
    else if (support) p = model.findSpotOnTop(S.furniture, support, f, model.clampOnTop(f, support, x, z));
    else p = model.clampToRoom(f, room, x, z);
    run(actions.moveFurniture(f.id, { x, z })).finally(rerender);
    const fitted = p && gaps({ ...f, ...p }, room);
    const shown = fitted && (side === 'left' ? fitted.left : fitted.back);
    // Only a real correction is worth a word (a piece bigger than the room has no place that fits; a refusal says why).
    if (p && (Math.abs(p.x - x) > 0.05 || Math.abs(p.z - z) > 0.05) && shown >= 0) {
      let where = support ? `「${nameOf(support)}」の天板` : '部屋';
      if (home) where = `「${nameOf(support)}」の「${home.label}」`;
      const from = model.isRectRoom(room) ? `${side === 'left' ? '左' : '奥'}の壁` : side === 'left' ? '部屋の左端' : '奥の端';
      furnView.sayPos(`${where}に収まるように、${from}から${model.formatCm(shown)}cmにしました`);
    } else {
      furnView.sayPos('');
    }
    return undefined;
  }

  // 床からの高さ: between the floor and the ceiling (a value past the ceiling is put just under it, one below the floor
  // on the floor, and the field says so).
  function commitY(raw, field) {
    const f = selectedF();
    if (!f) return T.missing;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    const room = S.room;
    const y = room ? model.clampY(f, room, v) : Math.max(0, v);
    run(actions.updateFurniture(f.id, { y })).finally(rerender);
    if (v > y + 0.05) queueMicrotask(() => field.setNote(`天井に収まるように、床からの高さを${model.formatCm(y)}cmにしました`));
    else if (v < -0.05) queueMicrotask(() => field.setNote('床より下にはできないため、床からの高さを0cmにしました'));
    return undefined;
  }

  function commitColor(value) {
    const color = safeColor(value);
    const f = selectedF();
    if (!f || !color || color === safeColor(f.color)) return;
    run(actions.updateFurniture(f.id, { color })).finally(rerender);
  }

  function rotate(delta) {
    const f = selectedF();
    if (f) run(actions.rotateFurniture(f.id, delta));
  }

  // 向き as a number: turned to that angle (whole degrees, the controller rounds); a refusal says why on the field. The
  // number the field shows, entered again, turns nothing: an angle 壁に沿わせる set (288.434949, shown 288.4) stays.
  function commitAngle(raw, field) {
    const f = selectedF();
    if (!f) return T.missing;
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return T.numberOnly;
    if (v === parseCm(field.shown)) return undefined;
    actions.rotateFurnitureTo(f.id, v).catch((err) => {
      if (err?.code === 'invalid') field.setError(err.message);
      else report(err);
    }).finally(rerender);
    return undefined;
  }

  // 壁に沿わせる: its back against the nearest wall, turned like it, at the same height (design 2026-11-05 §7.7).
  function alignToWall() {
    const f = selectedF();
    if (f) run(actions.alignFurniture(f.id), T.aligned).finally(rerender);
  }

  // 置き場所: '' is the floor, the id of a piece for its top, 'pieceId|cellId' for one of its compartments. A refusal
  // says why; the select shows the stored place again.
  function placeOn(value) {
    const f = selectedF();
    if (!f) return;
    const cut = value.indexOf('|');
    const supportId = (cut < 0 ? value : value.slice(0, cut)) || null;
    const cellId = cut < 0 ? null : value.slice(cut + 1) || null;
    const support = supportId ? findF(supportId) : null;
    run(actions.placeFurniture(f.id, supportId, cellId), () => {
      if (cellId) return `「${nameOf(f)}」を「${nameOf(support)}」の「${model.cellLabel(support, cellId)}」に置きました`;
      return supportId ? `「${nameOf(f)}」を「${nameOf(support)}」の上に置きました` : `「${nameOf(f)}」を床に置きました`;
    }).finally(rerender);
  }

  async function duplicate() {
    const f = selectedF();
    if (!f || busy) return;
    busy += 1;
    rerender();
    try {
      const id = await actions.duplicateFurniture(f.id);
      const copy = findF(id);
      const big = tooBigNote(copy);
      const crowded = crowdedNote(copy);
      const dismiss = toast(`${T.duplicated}${big}${crowded}`, big || crowded ? 'info' : 'success', !!big);
      if (big) bigToast = { id: copy.id, note: big, dismiss };
    } catch (err) {
      report(err);
    } finally {
      busy -= 1;
      rerender();
    }
  }

  // マイ家具に保存 (SPEC §13.6): the piece as it is now, ready to add again from the catalog.
  async function saveTemplate() {
    const f = selectedF();
    if (!f || savingTemplate) return;
    savingTemplate = true;
    rerender();
    try {
      await run(actions.saveTemplate(f.id), (r) => `マイ家具に「${r?.name ?? nameOf(f)}」を保存しました`);
    } finally {
      savingTemplate = false;
      rerender();
    }
  }

  // A piece that carries others (on its top or in its compartments) asks first what happens to them, then (when the
  // pieces going hold things) what happens to the things; any other piece asks once, as before.
  async function deleteFlow() {
    const f = selectedF();
    if (!f || flowOpen) return;
    flowOpen = true;
    // Where a piece's boxes are: all on its top, all in its compartments or both, and the word for it.
    const placeOf = (kids) => {
      const onTop = kids.filter((c) => !c.restsIn).length;
      return onTop === kids.length ? 'top' : onTop ? 'both' : 'cell';
    };
    const WORDS = { top: '上', cell: '中', both: '上や中' };
    try {
      const name = nameOf(f);
      const children = model.childrenOf(f, S.furniture);
      let withChildren = false;
      if (children.length) {
        const first = nameOf(children[0]);
        const n = children.length;
        const bodies = {
          top: n === 1 ? `上に「${first}」が載っています。` : `上に「${first}」など${n}個が載っています。`,
          cell: n === 1 ? `中に「${first}」が入っています。` : `中に「${first}」など${n}個が入っています。`,
          both: `上と中に「${first}」など${n}個の箱があります。`,
        };
        const where = placeOf(children);
        const what = await ui.choose({
          title: `「${name}」を削除しますか？`,
          body: bodies[where],
          options: [
            { value: 'down', label: where === 'top' ? '箱を床に下ろす' : '箱を床に出す' },
            { value: 'all', label: '箱も一緒に削除', danger: true },
          ],
        });
        if (what !== 'down' && what !== 'all') return;
        withChildren = what === 'all';
      }
      const kids = withChildren ? model.childrenOf(f, S.furniture) : [];
      const going = [f, ...kids];
      const n = going.reduce((sum, x) => sum + (S.itemCounts[x.id]?._total ?? 0), 0);
      let withItems = false;
      if (n > 0) {
        const choice = await ui.choose({
          title: `「${name}」を削除しますか？`,
          body: `${kids.length ? `「${name}」と${WORDS[placeOf(kids)]}の箱に` : '中に'}${n}個の物が登録されています。物を残すと「場所が未設定」になり、あとで別の場所に移せます。`,
          options: [
            { value: 'all', label: '中の物も削除', danger: true },
            { value: 'keep', label: '物は残す（場所が未設定に）' },
          ],
        });
        if (choice !== 'all' && choice !== 'keep') return;
        withItems = choice === 'all';
      } else if (!children.length) {
        const ok = await ui.confirm({ title: `「${name}」を削除しますか？`, body: 'この家具を部屋から削除します。', confirmLabel: '削除する', danger: true });
        if (!ok) return;
      }
      const hadFocus = root.contains(doc.activeElement) || doc.activeElement === doc.body;
      const options = children.length ? { withItems, withChildren } : { withItems };
      const done = await run(actions.deleteFurniture(f.id, options).then(() => true), T.deleted);
      if (done && hadFocus) pendingFocus = () => roomView.firstFocusable();
      rerender();
    } finally {
      flowOpen = false;
    }
  }

  // ------------------------------------------------------------------------------------ desk parts

  // The lines of a 部品 list (a desk's, a bed's) in `grid`: a part's name, its control, and under them the sizes shown
  // while the part is there; なし / あり (なし / 左 / 右) toggle buttons; cm fields whose value goes to
  // commit(change, field), which returns a message to keep the typed text with.
  function partRows(grid, commit) {
    function line(key, label, control, labelFor = null) {
      const labelEl = labelFor
        ? h('label', { class: 'ed-prow-label', for: labelFor, text: label })
        : h('span', { class: 'ed-prow-label', 'aria-hidden': 'true', text: label });
      const sub = h('div', { class: 'ed-prow-sub', hidden: true });
      const node = h('div', { class: 'ed-prow', 'data-part': key }, labelEl, h('div', { class: 'ed-prow-ctl' }, control), sub);
      grid.append(node);
      return { node, sub };
    }

    // The pressed button is the stored state.
    function seg(name, options, onPick) {
      const buttons = options.map(([value, text]) =>
        h('button', { type: 'button', class: 'ed-seg-btn', 'data-value': value, 'aria-pressed': 'false' }, text));
      const group = h('div', { class: 'ed-seg', role: 'group', 'aria-label': name }, buttons);
      group.addEventListener('click', (e) => {
        const b = e.target.closest('[data-value]');
        if (b && b.getAttribute('aria-pressed') !== 'true' && e.detail < 2) onPick(b.dataset.value);
      });
      return { group, set: (v) => { for (const b of buttons) setAttr(b, 'aria-pressed', String(b.dataset.value === v)); } };
    }

    function sizeField(label, name, make) {
      const field = createField({
        label, unit: 'cm', number: true,
        onCommit: (raw) => {
          const v = parseCm(raw);
          return Number.isFinite(v) ? commit(make(v), field) : T.numberOnly;
        },
      });
      field.input.setAttribute('aria-label', `${name}（cm）`);
      return field;
    }

    return { line, seg, sizeField };
  }

  // The confirm dialog for things in the cells a part change removes (`removed`), or null when no thing loses its place.
  function partLosses(f, removed, change) {
    const counts = S.itemCounts[f.id] || {};
    const gone = new Set(removed);
    let n = 0;
    for (const id of gone) n += counts[id] ?? 0;
    if (!n) return null;
    // Which parts they are in (an old desk grid is looked at as the parts it becomes).
    const piece = model.hasParts(f) ? f : { ...f, layout: model.convertLegacyDesk(f.layout, f) ?? f.layout };
    const names = new Map(model.furnitureParts(piece).map((p) => [p.key, p.name]));
    const byPart = new Map();
    for (const c of model.computeCells(piece)) {
      const e = byPart.get(c.part) ?? { all: 0, gone: 0, n: 0 };
      byPart.set(c.part, e);
      e.all += 1;
      if (gone.has(c.id)) {
        e.gone += 1;
        e.n += counts[c.id] ?? 0;
      }
    }
    const hit = [...byPart].filter(([, e]) => e.n > 0);
    const name = change.part === 'center' ? 'センター引き出し' : change.part === 'mirrorcab' ? 'ミラーキャビネット'
      : hit.map(([k]) => names.get(k) || T.parts).join('・');
    if (change.part === 'center' || change.part === 'mirrorcab' || hit.every(([, e]) => e.gone === e.all)) {
      return {
        title: `「${name}」を外しますか？`,
        body: `${name}に${n}個の物が登録されています。外すと「場所が未設定」になり、あとで別の場所に移せます。`,
        confirmLabel: '外す',
        danger: true,
      };
    }
    return {
      title: `「${name}」の段を減らしますか？`,
      body: `なくなる段に${n}個の物が登録されています。減らすと「場所が未設定」になり、あとで別の場所に移せます。`,
      confirmLabel: '減らす',
      danger: true,
    };
  }

  // 部品 (SPEC §13.6): a desk's parts switched on and off and sized, each change written at once through
  // model.applyDeskPart (an old desk grid becomes parts with its first change; every cell id stays). Desks only;
  // a desk grid that cannot become parts gets one sentence instead. Notes about sizes and refusals are toasts (the
  // list is long on a phone), a refused size typed in a field stays there with its message, and so does the size
  // the model fitted it to.
  function createPartsEditor() {
    const SIDES = [['', 'なし'], ['left', '左'], ['right', '右']];
    const hint = h('p', { class: 'ed-hint ed-hint-quiet' }, h('span', { text: T.partsHint }));
    const fixed = h('p', { class: 'ed-empty', hidden: true, text: T.deskFixed });
    const fig = h('div', { class: 'ed-parts-fig', 'aria-hidden': 'true' });
    const grid = h('div', { class: 'ed-prows' });
    const mirrorBtn = btn('ed-btn-secondary ed-parts-mirror', 'swap', T.mirror, { 'data-act': 'mirror' });
    mirrorBtn.addEventListener('click', (e) => { if (e.detail < 2) commitPart({ part: 'mirror' }); });
    const rootEl = h('section', { class: 'ed-sec ed-parts', hidden: true },
      h('h3', { class: 'ed-sec-title', text: T.parts }), hint, fixed, fig, grid, mirrorBtn);
    const { line, seg, sizeField } = partRows(grid, (change, field) => commitPart(change, field));

    const steps = (name, change) => createStepper({ label: '段数', name: `${name}の段数`, min: 1, max: L.partRowsMax, onStep: (d) => stepPart(change, d) });

    const center = seg('センター引き出し', ON_OFF, (v) => commitPart({ part: 'center', on: v === 'on' }));
    line('center', 'センター引き出し', center.group);

    const pedestals = {};
    for (const side of ['left', 'right']) {
      const name = side === 'left' ? '左袖' : '右袖';
      const select = h('select', { class: 'ed-select', id: uid('ped') });
      select.addEventListener('change', () => commitPart({ part: 'pedestal', side, kind: select.value || null }));
      const l = line(`pedestal-${side}`, name, h('span', { class: 'ed-select-wrap' }, select), select.id);
      const n = steps(name, { part: 'pedestal', side });
      const w = sizeField('幅', `${name}の幅`, (v) => ({ part: 'pedestal', side, w: v }));
      l.sub.append(n.root, w.root);
      pedestals[side] = { select, n, w, sub: l.sub };
    }

    const hutch = seg('上棚', ON_OFF, (v) => commitPart({ part: 'hutch', on: v === 'on' }));
    const hutchLine = line('hutch', '上棚', hutch.group);
    const hutchN = steps('上棚', { part: 'hutch' });
    const hutchD = sizeField('奥行き', '上棚の奥行き', (v) => ({ part: 'hutch', d: v }));
    hutchLine.sub.append(hutchN.root, hutchD.root);

    const wagon = seg('ワゴン', SIDES, (v) => commitPart({ part: 'wagon', side: v || null }));
    const wagonLine = line('wagon', 'ワゴン', wagon.group);
    const wagonN = steps('ワゴン', { part: 'wagon' });
    const wagonW = sizeField('幅', 'ワゴンの幅', (v) => ({ part: 'wagon', w: v }));
    const wagonD = sizeField('奥行き', 'ワゴンの奥行き', (v) => ({ part: 'wagon', d: v }));
    const wagonH = sizeField('高さ', 'ワゴンの高さ', (v) => ({ part: 'wagon', h: v }));
    wagonLine.sub.append(wagonN.root, wagonW.root, wagonD.root, wagonH.root);

    const rack = seg('サイドラック', SIDES, (v) => commitPart({ part: 'rack', side: v || null }));
    const rackLine = line('rack', 'サイドラック', rack.group);
    const rackN = steps('サイドラック', { part: 'rack' });
    const rackW = sizeField('幅', 'サイドラックの幅', (v) => ({ part: 'rack', w: v }));
    rackLine.sub.append(rackN.root, rackW.root);

    const wing = seg('L字', SIDES, (v) => commitPart({ part: 'wing', side: v || null }));
    const wingLine = line('wing', 'L字', wing.group);
    const wingW = sizeField('幅', 'L字の幅', (v) => ({ part: 'wing', w: v }));
    wingLine.sub.append(wingW.root);

    // Sizes of the desk itself: their own lines (the field's label stays for screen readers).
    const topH = sizeField('天板の高さ', '天板の高さ', (v) => ({ part: 'topH', value: v }));
    const mainD = sizeField('本体の奥行き', '本体の奥行き', (v) => ({ part: 'mainD', value: v }));
    for (const fl of [topH, mainD]) fl.labelEl.classList.add('visually-hidden');
    const topLine = line('topH', '天板の高さ', topH.root);
    const mainLine = line('mainD', '本体の奥行き', mainD.root);
    const fields = [pedestals.left.w, pedestals.right.w, hutchD, wagonW, wagonD, wagonH, rackW, wingW, topH, mainD];

    function stepPart(change, d) {
      const s = model.deskSummary(selectedF());
      const p = change.part === 'pedestal' ? s?.pedestal[change.side] : s?.[change.part];
      if (!p) return;
      const n = clamp(p.n + d, 1, L.partRowsMax);
      if (n !== p.n) commitPart({ ...change, n });
    }

    // Works the change out now, so a refusal shows at once (a field gets it back as its message), then writes it.
    function commitPart(change, field = null) {
      const f = selectedF();
      if (!f) return T.missing;
      const res = model.applyDeskPart(f, change);
      const msg = res.patch ? keepsTop(f, res.patch, change) : res.errors?.[0] || T.generic;
      if (msg) {
        if (field) return msg;
        toast(msg, 'error');
        rerender();
        return undefined;
      }
      writePart(change, field);
      return undefined;
    }

    // A box resting on the desk needs its flat top: 上棚, サイドラック and L字 wait until it is moved off (boxes in its
    // compartments are no reason).
    function keepsTop(f, patch, change) {
      const kids = model.topChildrenOf(f, S.furniture);
      if (!kids.length || model.canHold({ ...f, ...patch }, null)) return '';
      const part = { hutch: '上棚', rack: 'サイドラック', wing: 'L字' }[change.part] ?? '部品';
      const what = `「${nameOf(kids[0])}」${kids.length > 1 ? `など${kids.length}個` : ''}`;
      return `上に${what}が載っているため、${part}は付けられません。先に床かほかの家具に移してください。`;
    }

    // Asks first when things would lose their place, then works the change out again on the latest data and
    // writes it. Says what the model changed besides: the desk's size, or a size or row count it had to fit.
    async function writePart(change, field) {
      let f = selectedF();
      let res = model.applyDeskPart(f, change);
      const ask = partLosses(f, res.removed, change);
      if (ask) {
        const ok = await ui.confirm(ask);
        f = ok ? selectedF() : null;
        res = f ? model.applyDeskPart(f, change) : null;
        if (!res?.patch) {
          if (res) toast(res.errors?.[0] || T.generic, 'error');
          rerender();
          return;
        }
      }
      try {
        await actions.updateFurniture(f.id, res.patch);
        const after = { ...f, ...res.patch };
        const { high, lowered } = 'height' in res.patch ? ceilingNotes(f, after, S?.room) : {};
        // A wagon size the model had to fit: its note goes on the field.
        const wagonFit = change.part === 'wagon' && ['w', 'd', 'h'].some((k) => change[k] != null) ? res.note : '';
        const fit = fitted(change, after) || wagonFit;
        const note = wagonFit ? '' : res.note;
        if (note || high || lowered) toast([note, high, lowered].filter(Boolean).join('。'), 'info');
        if (fit) {
          if (field) queueMicrotask(() => field.setNote(fit));
          else toast(fit, 'info');
        }
        if (change.part === 'mirror') toast(T.mirrored, 'success');
      } catch (err) {
        if (field && err?.code === 'invalid' && err.message) field.setError(err.message);
        else report(err);
      } finally {
        rerender();
      }
    }

    // When the model had to fit a size or a row count asked for, what it became.
    function fitted(change, after) {
      const s = model.deskSummary(after);
      if (!s) return '';
      const p = change.part === 'pedestal' ? s.pedestal[change.side] : s[change.part];
      const off = (a, b) => a != null && b != null && Math.abs(a - b) > 0.05;
      const cm = (v) => `${model.formatCm(v)}cm`;
      if (change.n != null && p && p.n !== change.n) return `区画が小さくなりすぎるため、${p.n}段までにしました`;
      if (change.w != null && p && off(p.w, change.w)) return `入る大きさに合わせて、幅を${cm(p.w)}にしました`;
      if (change.d != null && p && off(p.d, change.d)) return `入る大きさに合わせて、奥行きを${cm(p.d)}にしました`;
      if (change.part === 'topH' && off(s.topH, change.value)) return `入る大きさに合わせて、天板の高さを${cm(s.topH)}にしました`;
      if (change.part === 'mainD' && off(s.mainD, change.value)) return `入る大きさに合わせて、本体の奥行きを${cm(s.mainD)}にしました`;
      return '';
    }

    return {
      root: rootEl,
      reset() {
        rootEl.__deps = null;
        for (const fl of fields) fl.sync('', { force: true });
      },
      update(state, f, fresh) {
        const sum = model.deskSummary(f);
        show(rootEl, !!sum);
        if (!sum || (!changed(rootEl, [f, epoch]) && !fresh)) return;
        const isFixed = sum.mode === 'fixed';
        show(fixed, isFixed);
        for (const n of [hint, fig, grid]) show(n, !isFixed);
        const sided = !!(sum.pedestal.left || sum.pedestal.right || sum.wagon || sum.rack || sum.wing);
        show(mirrorBtn, !isFixed && sided);
        if (isFixed) return;
        fig.replaceChildren(miniFront(model, f));
        const force = fresh;
        center.set(sum.center ? 'on' : 'off');
        for (const side of ['left', 'right']) {
          const p = sum.pedestal[side];
          const c = pedestals[side];
          const options = [{ value: '', label: 'なし' }, ...PEDESTAL_KINDS.map((k) => ({ value: k, label: kindLabel(k) }))];
          if (p && !PEDESTAL_KINDS.includes(p.kind)) {
            options.push({ value: p.kind, label: p.kind === 'mixed' ? 'いろいろ' : kindLabel(p.kind), disabled: true });
          }
          setOptions(c.select, options);
          setValue(c.select, p ? p.kind : '');
          show(c.sub, !!p);
          if (p) {
            c.n.set(p.n);
            c.w.sync(model.formatCm(p.w), { force });
          }
        }
        hutch.set(sum.hutch ? 'on' : 'off');
        show(hutchLine.sub, !!sum.hutch);
        if (sum.hutch) {
          hutchN.set(sum.hutch.n);
          hutchD.sync(model.formatCm(sum.hutch.d), { force });
        }
        wagon.set(sum.wagon?.side ?? '');
        show(wagonLine.sub, !!sum.wagon);
        const box = sum.wagon ? model.wagonBox(f) : null;
        if (sum.wagon) wagonN.set(sum.wagon.n);
        if (box) {
          wagonW.sync(model.formatCm(box.w), { force });
          wagonD.sync(model.formatCm(box.d), { force });
          wagonH.sync(model.formatCm(box.h), { force });
        }
        rack.set(sum.rack?.side ?? '');
        show(rackLine.sub, !!sum.rack);
        if (sum.rack) {
          rackN.set(sum.rack.n);
          rackW.sync(model.formatCm(sum.rack.w), { force });
        }
        wing.set(sum.wing?.side ?? '');
        show(wingLine.sub, !!sum.wing);
        if (sum.wing) wingW.sync(model.formatCm(sum.wing.w), { force });
        show(topLine.node, !!(sum.hutch || sum.rack));
        topH.sync(model.formatCm(sum.topH), { force });
        show(mainLine.node, !!sum.wing);
        mainD.sync(model.formatCm(sum.mainD), { force });
      },
    };
  }

  // 部品 of a bed that takes a 宮棚 (the shelf at its head): put on, taken off and sized through model.applyBedPart, as a
  // desk's parts are. The same confirm when things lose their place; what the model changed besides is a toast, a size
  // it had to fit is the field's note.
  function createBedPartsEditor() {
    const hint = h('p', { class: 'ed-hint ed-hint-quiet' }, h('span', { text: T.bedPartsHint }));
    const fig = h('div', { class: 'ed-parts-fig', 'aria-hidden': 'true' });
    const grid = h('div', { class: 'ed-prows' });
    const rootEl = h('section', { class: 'ed-sec ed-bedparts', hidden: true },
      h('h3', { class: 'ed-sec-title', text: T.parts }), hint, fig, grid);
    const { line, seg, sizeField } = partRows(grid, (change, field) => commitPart(change, field));

    const miya = seg('宮棚', ON_OFF, (v) => commitPart({ part: 'miya', on: v === 'on' }));
    const miyaLine = line('miya', '宮棚', miya.group);
    const miyaD = sizeField('奥行き', '宮棚の奥行き', (v) => ({ part: 'miya', d: v }));
    const miyaH = sizeField('高さ', '宮棚の高さ', (v) => ({ part: 'miya', h: v }));
    miyaLine.sub.append(miyaD.root, miyaH.root);
    const fields = [miyaD, miyaH];

    // Works the change out now, so a refusal shows at once (a field gets it back as its message), then writes it.
    function commitPart(change, field = null) {
      const f = selectedF();
      if (!f) return T.missing;
      const res = model.applyBedPart(f, change);
      if (!res.patch) {
        const msg = res.errors?.[0] || T.generic;
        if (field) return msg;
        toast(msg, 'error');
        rerender();
        return undefined;
      }
      writePart(change, field);
      return undefined;
    }

    async function writePart(change, field) {
      let f = selectedF();
      let res = model.applyBedPart(f, change);
      const ask = partLosses(f, res.removed, change);
      if (ask) {
        const ok = await ui.confirm(ask);
        f = ok ? selectedF() : null;
        res = f ? model.applyBedPart(f, change) : null;
        if (!res?.patch) {
          if (res) toast(res.errors?.[0] || T.generic, 'error');
          rerender();
          return;
        }
      }
      try {
        await actions.updateFurniture(f.id, res.patch);
        const after = { ...f, ...res.patch };
        const { high, lowered } = 'height' in res.patch ? ceilingNotes(f, after, S?.room) : {};
        const miyaNow = model.bedSummary(after)?.miya;
        const off = (a, b) => a != null && b != null && Math.abs(a - b) > 0.05;
        const fit = miyaNow && ((change.d != null && off(miyaNow.d, change.d)) || (change.h != null && off(miyaNow.h, change.h)))
          ? res.note : '';
        // A 宮棚 size that had to be fitted is the field's note; the bed's new 幅 or 高さ still goes in the toast.
        const sizes = [res.patch.width != null && `幅を${model.formatCm(res.patch.width)}cm`,
          res.patch.height != null && `高さを${model.formatCm(res.patch.height)}cm`].filter(Boolean).join('・');
        const what = change.d != null && change.h != null ? '大きさ' : change.d != null ? '奥行き' : '高さ';
        const note = fit ? (sizes ? `宮棚の${what}を変えたので、${sizes}にしました` : '') : res.note;
        if (note || high || lowered) toast([note, high, lowered].filter(Boolean).join('。'), 'info');
        if (fit) {
          if (field) queueMicrotask(() => field.setNote(fit));
          else toast(fit, 'info');
        }
      } catch (err) {
        if (field && err?.code === 'invalid' && err.message) field.setError(err.message);
        else report(err);
      } finally {
        rerender();
      }
    }

    return {
      root: rootEl,
      reset() {
        rootEl.__deps = null;
        for (const fl of fields) fl.sync('', { force: true });
      },
      update(state, f, fresh) {
        const sum = model.bedSummary(f);
        show(rootEl, !!sum);
        if (!sum || (!changed(rootEl, [f, epoch]) && !fresh)) return;
        fig.replaceChildren(miniFront(model, f));
        miya.set(sum.miya ? 'on' : 'off');
        show(miyaLine.sub, !!sum.miya);
        if (sum.miya) {
          miyaD.sync(model.formatCm(sum.miya.d), { force: fresh });
          miyaH.sync(model.formatCm(sum.miya.h), { force: fresh });
        }
      },
    };
  }

  // 部品 of a 洗面化粧台 (design 2026-11-06 §5.2): the mirror cabinet on or off, its depth and height
  // (model.applyVanityPart), the twin of the bed's 宮棚: the same confirm when things lose their place; what the model
  // changed besides is a toast, a size it had to fit is the field's note.
  function createVanityPartsEditor() {
    const hint = h('p', { class: 'ed-hint ed-hint-quiet' }, h('span', { text: T.vanityPartsHint }));
    const fig = h('div', { class: 'ed-parts-fig', 'aria-hidden': 'true' });
    const grid = h('div', { class: 'ed-prows' });
    const rootEl = h('section', { class: 'ed-sec ed-vanityparts', hidden: true },
      h('h3', { class: 'ed-sec-title', text: T.parts }), hint, fig, grid);
    const { line, seg, sizeField } = partRows(grid, (change, field) => commitPart(change, field));

    const cab = seg('ミラーキャビネット', ON_OFF, (v) => commitPart({ part: 'mirrorcab', on: v === 'on' }));
    const cabLine = line('mirrorcab', 'ミラーキャビネット', cab.group);
    const cabD = sizeField('奥行き', 'ミラーキャビネットの奥行き', (v) => ({ part: 'mirrorcab', d: v }));
    const cabH = sizeField('高さ', 'ミラーキャビネットの高さ', (v) => ({ part: 'mirrorcab', h: v }));
    cabLine.sub.append(cabD.root, cabH.root);
    const fields = [cabD, cabH];

    // Works the change out now, so a refusal shows at once (a field gets it back as its message), then writes it.
    function commitPart(change, field = null) {
      const f = selectedF();
      if (!f) return T.missing;
      const res = model.applyVanityPart(f, change);
      if (!res.patch) {
        const msg = res.errors?.[0] || T.generic;
        if (field) return msg;
        toast(msg, 'error');
        rerender();
        return undefined;
      }
      writePart(change, field);
      return undefined;
    }

    async function writePart(change, field) {
      let f = selectedF();
      let res = model.applyVanityPart(f, change);
      const ask = partLosses(f, res.removed, change);
      if (ask) {
        const ok = await ui.confirm(ask);
        f = ok ? selectedF() : null;
        res = f ? model.applyVanityPart(f, change) : null;
        if (!res?.patch) {
          if (res) toast(res.errors?.[0] || T.generic, 'error');
          rerender();
          return;
        }
      }
      try {
        await actions.updateFurniture(f.id, res.patch);
        const after = { ...f, ...res.patch };
        const { high, lowered } = 'height' in res.patch ? ceilingNotes(f, after, S?.room) : {};
        const cabNow = model.vanitySummary(after)?.mirrorcab;
        const off = (a, b) => a != null && b != null && Math.abs(a - b) > 0.05;
        const fit = cabNow && ((change.d != null && off(cabNow.d, change.d)) || (change.h != null && off(cabNow.h, change.h)))
          ? res.note : '';
        // A cabinet size that had to be fitted is the field's note; the vanity's new 幅 or 高さ still goes in the toast.
        const sizes = [res.patch.width != null && `幅を${model.formatCm(res.patch.width)}cm`,
          res.patch.height != null && `高さを${model.formatCm(res.patch.height)}cm`].filter(Boolean).join('・');
        const what = change.d != null && change.h != null ? '大きさ' : change.d != null ? '奥行き' : '高さ';
        const note = fit ? (sizes ? `ミラーキャビネットの${what}を変えたので、${sizes}にしました` : '') : res.note;
        if (note || high || lowered) toast([note, high, lowered].filter(Boolean).join('。'), 'info');
        if (fit) {
          if (field) queueMicrotask(() => field.setNote(fit));
          else toast(fit, 'info');
        }
      } catch (err) {
        if (field && err?.code === 'invalid' && err.message) field.setError(err.message);
        else report(err);
      } finally {
        rerender();
      }
    }

    return {
      root: rootEl,
      reset() {
        rootEl.__deps = null;
        for (const fl of fields) fl.sync('', { force: true });
      },
      update(state, f, fresh) {
        const sum = model.vanitySummary(f);
        show(rootEl, !!sum);
        if (!sum || (!changed(rootEl, [f, epoch]) && !fresh)) return;
        fig.replaceChildren(miniFront(model, f));
        cab.set(sum.mirrorcab ? 'on' : 'off');
        show(cabLine.sub, !!sum.mirrorcab);
        if (sum.mirrorcab) {
          cabD.sync(model.formatCm(sum.mirrorcab.d), { force: fresh });
          cabH.sync(model.formatCm(sum.mirrorcab.h), { force: fresh });
        }
      },
    };
  }

  // ------------------------------------------------------------------------------- layout editor

  function setDraft(patch) {
    const valid = !!patch && Object.values(patch).every((v) => v != null && (typeof v !== 'number' || Number.isFinite(v)));
    const next = valid ? patch : null;
    if (!next && !draft) return;
    draft = next;
    furnView.layout.renderPreview();
  }

  // What 段と仕切り edits (SPEC §13.6): the selected piece, or, for a desk of several parts, one part at a time as a
  // piece of its own (model.partFurniture: the part's size and frame, the same cell ids), written back into the whole
  // layout with model.withPartLayout; a bed with a 宮棚 always its main part (the 宮棚 has one fixed cell, so there is
  // no switcher: `parts` stays empty). → { f, view, key, parts } (key null: the piece itself) or null.
  function layoutTarget(f = selectedF()) {
    if (!f) return null;
    if (model.isPartsBed(f)) {
      const view = model.partFurniture(f, 'main');
      return view ? { f, view, key: 'main', parts: [] } : { f, view: f, key: null, parts: [] };
    }
    const parts = model.hasParts(f) ? model.furnitureParts(f) : [];
    if (parts.length < 2) return { f, view: f, key: null, parts };
    if (partSel.fid !== f.id) partSel = { fid: f.id, key: 'main', role: 'main', side: null };
    // A part that is gone (or whose key became a stored id with the first write): the part in its place, else 天板下.
    const p = parts.find((x) => x.key === partSel.key)
      ?? parts.find((x) => x.role === partSel.role && x.side === partSel.side) ?? parts[0];
    partSel = { fid: f.id, key: p.key, role: p.role, side: p.side };
    const view = model.partFurniture(f, p.key);
    return view ? { f, view, key: p.key, parts } : { f, view: f, key: null, parts };
  }

  // The whole layout for a target whose edited rows (the part's, or the piece's own layout) became `next`.
  const wholeLayout = (t, next) => (!next ? null : t.key == null ? next : model.withPartLayout(t.f.layout, t.key, next));

  // Pieces that keep one row of cells, so 段を追加 is off: the 跳ね上げ式ベッド (its deck lifts over that one row; a row
  // below it could not be reached) and the ファイルボックス (its slanted sides leave no room for a row above).
  const oneRowOnly = (f) => !!f && (model.styleOf(f) === 'liftbed' || model.PRESETS[f.type]?.look === 'file');

  function createLayoutEditor() {
    const summary = h('span', { class: 'ed-sec-count' });
    const switcher = h('div', { class: 'ed-partsw', role: 'group', 'aria-label': T.partSwitch, hidden: true });
    const preview = createPreview(openCell);
    const error = h('p', { class: 'ed-msg ed-layout-msg', role: 'alert', hidden: true });
    const frontNote = h('p', { class: 'ed-hint ed-hint-quiet', hidden: true });
    const lookNote = h('p', { class: 'ed-hint ed-hint-quiet', hidden: true });
    const orphanNote = h('p', { class: 'ed-hint ed-hint-quiet', hidden: true });
    const rows = h('ol', { class: 'ed-rows' });
    const addRowBtn = btn('ed-btn-secondary', 'plus', T.addRow, { 'data-act': 'add-row' });
    const evenBtn = btn('ed-btn-quiet ed-btn-sm', null, T.evenRows, { 'data-act': 'even-rows' });
    addRowBtn.addEventListener('click', () => { if (!isOff(addRowBtn)) addRow(); });
    evenBtn.addEventListener('click', () => { if (!isOff(evenBtn)) evenRows(); });
    switcher.addEventListener('click', (e) => {
      const b = e.target.closest('.ed-partsw-btn');
      if (b) pickPart(b.dataset.key);
    });
    const rootEl = h('section', { class: 'ed-sec ed-layout' },
      h('h3', { class: 'ed-sec-title' }, T.layout, summary),
      switcher,
      h('div', { class: 'ed-front-stick' }, preview.root, error),
      // The orphan note stays the first quiet note, as before round 2 (tests find it as the first .ed-hint-quiet).
      orphanNote, frontNote, lookNote, rows,
      h('div', { class: 'ed-actions' }, addRowBtn, evenBtn));

    const expanded = new Set();     // row keys whose cells are open
    let hoverKey = null;            // row highlighted from its card
    let danger = null;              // { rows:Set, cells:Set } a hovered delete would remove
    let current = null;             // the furniture shown: the piece, or the desk part being edited
    let whole = null;               // the selected piece
    let shownKey = null;            // the part shown (null: the piece itself)
    let counts = {};

    function setError(text) {
      setText(error, text || '');
      show(error, !!text);
    }

    function renderPreview() {
      if (!current) return;
      let f = current;
      if (draft) {
        // Only values that work are previewed. A size typed above is the whole desk's: the part is cut from it.
        const sized = !draft.layout && current !== whole;
        const next = sized ? { ...whole, ...draft } : { ...f, ...draft };
        if (!model.validateFurniture(next).length) f = sized ? model.partFurniture(next, current.partKey) ?? f : next;
      }
      preview.update(f, { counts, hoverKey, danger });
    }

    // The parts of a desk with several, 天板下 first; the pressed one is edited below.
    function renderSwitcher(t) {
      const many = t.parts.length > 1;
      show(switcher, many);
      if (!many) return;
      syncKeyed(switcher, t.parts, (p) => p.key, () => h('button', { type: 'button', class: 'ed-partsw-btn' }), (b, p) => {
        setText(b, p.name);
        setAttr(b, 'aria-pressed', String(p.key === t.key));
      });
    }

    function pickPart(key) {
      const f = selectedF();
      const p = f && model.furnitureParts(f).find((x) => x.key === key);
      if (!p || p.key === partSel.key) return;
      partSel = { fid: f.id, key: p.key, role: p.role, side: p.side };
      draft = null;
      rerender();
    }

    function hoverRow(key, on) {
      const next = on ? key : (hoverKey === key ? null : hoverKey);
      if (next === hoverKey) return;
      hoverKey = next;
      renderPreview();
    }

    function warn(next) {
      danger = next;
      renderPreview();
    }

    function createCard() {
      const tapeText = h('span');
      const tape = h('span', { class: 'ed-tape' }, tapeText);
      const count = h('span', { class: 'ed-chip' });
      const up = iconBtn('arrowUp', '上へ移動');
      const down = iconBtn('arrowDown', '下へ移動');
      const del = iconBtn('trash', 'この段を削除', 'ed-ibtn-danger');
      const card = h('li', { class: 'ed-card' });
      const key = () => card.dataset.key;
      const kind = createSelect({ label: '種類', onChange: (v) => setRowKind(key(), v, tapeText.textContent) });
      const cols = createStepper({ label: '区画', min: 1, max: L.maxCols, onStep: (d) => stepCols(key(), d) });
      const height = createField({
        label: '高さ', unit: 'cm', number: true,
        onCommit: (raw) => commitRowHeight(key(), raw),
        onDraft: (raw) => draftLayout(raw == null ? null : (f) => rowHeightLayout(f, key(), raw)),
      });
      const boxId = uid('cells');
      const toggleText = h('span', { text: T.cellsToggle });
      const toggle = h('button', { type: 'button', class: 'ed-disclosure', 'aria-expanded': 'false', 'aria-controls': boxId },
        ic('chevron', 16, 'ed-ic ed-disclosure-ic'), toggleText);
      const cellsList = h('div', { class: 'ed-cells' });
      const evenCellsBtn = btn('ed-btn-quiet ed-btn-sm', null, T.evenCells);
      const cellsBox = h('div', { class: 'ed-cellsbox', id: boxId, hidden: true }, cellsList, evenCellsBtn);
      const labelId = uid('row');
      tapeText.id = labelId;
      card.append(h('div', { class: 'ed-card-in', role: 'group', 'aria-labelledby': labelId },
        h('div', { class: 'ed-card-head' }, tape, count, h('span', { class: 'ed-card-tools' }, up, down, del)),
        h('div', { class: 'ed-card-grid' }, kind.root, cols.root, height.root),
        toggle, cellsBox));

      up.addEventListener('click', () => moveRow(key(), -1, up));
      down.addEventListener('click', () => moveRow(key(), 1, down));
      del.addEventListener('click', () => removeRow(key()));
      toggle.addEventListener('click', () => {
        if (expanded.has(key())) expanded.delete(key());
        else expanded.add(key());
        renderCards();
      });
      evenCellsBtn.addEventListener('click', () => evenCells(key()));
      card.addEventListener('pointerenter', () => hoverRow(key(), true));
      card.addEventListener('pointerleave', () => hoverRow(key(), false));
      card.addEventListener('focusin', () => hoverRow(key(), true));
      card.addEventListener('focusout', (e) => { if (!card.contains(e.relatedTarget)) hoverRow(key(), false); });
      const rowDanger = () => warn({ rows: new Set([key()]), cells: new Set() });
      del.addEventListener('pointerenter', rowDanger);
      del.addEventListener('focus', rowDanger);
      del.addEventListener('pointerleave', () => warn(null));
      del.addEventListener('blur', () => warn(null));
      cols.minus.addEventListener('pointerenter', () => {
        const row = rowByKey(key());
        if (row && row.cells.length > 1) warn({ rows: new Set(), cells: new Set([row.cells[row.cells.length - 1].id]) });
      });
      cols.minus.addEventListener('pointerleave', () => warn(null));

      return Object.assign(card, {
        __tape: tapeText, __count: count, __up: up, __down: down, __del: del, __kind: kind, __cols: cols,
        __height: height, __toggle: toggle, __toggleText: toggleText, __cellsBox: cellsBox, __cellsList: cellsList,
        __even: evenCellsBtn,
      });
    }

    function updateCard(card, { row, index, total, cm, geo }) {
      const key = row.cells[0].id;
      const n = row.cells.reduce((s, c) => s + (counts[c.id] ?? 0), 0);
      setText(card.__tape, `${index + 1}段目`);
      card.__tape.parentNode.style.setProperty('--tilt', `${TILTS[index % TILTS.length]}deg`);
      setText(card.__count, n ? `${n}個` : '');
      show(card.__count, n > 0);
      card.__up.disabled = index === 0;
      card.__down.disabled = index === total - 1;
      card.__del.disabled = total <= 1;
      setAttr(card.__up, 'aria-label', `${index + 1}段目を上へ移動`);
      setAttr(card.__down, 'aria-label', `${index + 1}段目を下へ移動`);
      setAttr(card.__del, 'aria-label', `${index + 1}段目を削除`);
      const rk = model.rowKind(row);
      const offered = model.kindsFor(whole ?? current, shownKey ?? 'main', index);
      const options = offered.map((k) => ({ value: k, label: kindLabel(k) }));
      if (rk === 'mixed') options.unshift({ value: 'mixed', label: 'いろいろ', disabled: true });
      else if (!offered.includes(rk)) options.unshift({ value: rk, label: kindLabel(rk), disabled: true }); // kept, not offered
      setOptions(card.__kind.select, options);
      setValue(card.__kind.select, rk);
      card.__cols.set(row.cells.length);
      const single = total <= 1;
      card.__height.input.disabled = single;
      setAttr(card.__height.input, 'title', single ? T.singleRow : null);
      card.__height.sync(model.formatCm(cm));
      const open = expanded.has(key);
      setAttr(card.__toggle, 'aria-expanded', String(open));
      setText(card.__toggleText, row.cells.length > 1 ? `${T.cellsToggle}（${row.cells.length}）` : T.cellsToggle);
      show(card.__cellsBox, open);
      card.classList.toggle('is-open', open);
      card.classList.toggle('is-void', rk === 'void');
      show(card.__even, row.cells.length > 1 && new Set(row.cells.map((c) => c.w)).size > 1);
      if (open) {
        syncKeyed(card.__cellsList, row.cells, (c) => c.id, createCellRow,
          (node, c, ci) => updateCellRow(node, { cell: c, ci, n: row.cells.length, geo: geo[ci], rowIndex: index, rowCount: total }));
      }
    }

    function createCellRow() {
      const node = h('div', { class: 'ed-cellrow' });
      const key = () => node.dataset.key;
      const pos = h('span', { class: 'ed-cell-pos' });
      const count = h('span', { class: 'ed-chip' });
      const del = iconBtn('trash', 'この区画を削除', 'ed-ibtn-danger');
      const kind = createSelect({ label: '種類', onChange: (v) => setCellKind(key(), v) });
      const width = createField({
        label: '幅', unit: 'cm', number: true,
        onCommit: (raw) => commitCellWidth(key(), raw),
        onDraft: (raw) => draftLayout(raw == null ? null : (f) => cellWidthLayout(f, key(), raw)),
      });
      const label = createField({ label: '名前', maxLength: L.labelMax, onCommit: (raw) => commitCellLabel(key(), raw) });
      node.append(h('div', { class: 'ed-cellrow-head' }, pos, count, del),
        h('div', { class: 'ed-cellrow-grid' }, kind.root, width.root, label.root));
      del.addEventListener('click', () => removeCell(key()));
      del.addEventListener('pointerenter', () => warn({ rows: new Set(), cells: new Set([key()]) }));
      del.addEventListener('pointerleave', () => warn(null));
      node.addEventListener('pointerenter', () => preview.markCell(key(), true));
      node.addEventListener('pointerleave', () => preview.markCell(key(), false));
      return Object.assign(node, { __pos: pos, __count: count, __del: del, __kind: kind, __width: width, __label: label });
    }

    function updateCellRow(node, { cell, ci, n, geo, rowIndex, rowCount }) {
      const word = columnWord(ci, n);
      setText(node.__pos, word);
      const k = counts[cell.id] ?? 0;
      setText(node.__count, k ? `${k}個` : '');
      show(node.__count, k > 0);
      show(node.__del, n > 1);
      setAttr(node.__del, 'aria-label', `${word}の区画を削除`);
      const offered = model.kindsFor(whole ?? current, shownKey ?? 'main', rowIndex);
      const options = offered.map((x) => ({ value: x, label: kindLabel(x) }));
      if (!offered.includes(cell.kind)) options.unshift({ value: cell.kind, label: kindLabel(cell.kind), disabled: true });
      setOptions(node.__kind.select, options);
      setValue(node.__kind.select, cell.kind);
      setAttr(node.__kind.select, 'aria-label', `${word}の種類`);
      show(node.__width.root, n > 1);
      node.__width.sync(geo ? model.formatCm(geo.x1 - geo.x0) : '');
      setAttr(node.__width.input, 'aria-label', `${word}の幅（cm）`);
      const auto = model.defaultCellLabel(rowIndex, rowCount, ci, n, cell.kind, current?.partName);
      setAttr(node.__label.input, 'placeholder', `${auto}（自動）`);
      setAttr(node.__label.input, 'aria-label', `${word}の名前（空欄なら「${auto}」）`);
      node.__label.sync(cell.label ?? '');
      node.classList.toggle('is-void', cell.kind === 'void');
    }

    function renderCards() {
      const f = current;
      if (!f) return;
      const layoutRows = model.normalizeLayout(f.layout).rows;
      const geo = model.computeCells(f);
      const sizes = rowSizes(f);
      syncKeyed(rows, layoutRows, (r) => r.cells[0].id, createCard, (card, row, index) => updateCard(card, {
        row, index, total: layoutRows.length, cm: sizes[index] ?? 0, geo: geo.filter((c) => c.row === index),
      }));
      for (const key of [...expanded]) if (!layoutRows.some((r) => r.cells[0].id === key)) expanded.delete(key);
      const cellsTotal = layoutRows.reduce((s, r) => s + r.cells.length, 0);
      setText(summary, `${layoutRows.length}段・${cellsTotal}区画`);
      setOff(addRowBtn, layoutRows.length >= L.maxRows || oneRowOnly(whole ?? f));
      show(evenBtn, layoutRows.length > 1);
      setOff(evenBtn, new Set(layoutRows.map((r) => r.h)).size <= 1); // pressing it makes it off: it keeps the focus
      const inCells = model.storageCells(whole ?? f).reduce((s, c) => s + (counts[c.id] ?? 0), 0); // the whole piece's
      const lost = (counts._total ?? 0) - inCells;
      show(orphanNote, lost > 0);
      if (lost > 0) {
        orphanNote.replaceChildren(ic('info', 16),
          h('span', { text: `場所が未設定の物が${lost}個あります。見るモードの一覧から、ほかの場所に移せます。` }));
      }
      renderFrontNotes(whole ?? f, f);
    }

    // The quiet notes under the preview (design 2026-11-06 §5.1): how the piece draws its doors (model.frontRule; the
    // mirror cabinet when it is the part shown) and its wagon look (model.lookOf). Hidden when there is nothing to say.
    function renderFrontNotes(piece, shown) {
      const rule = model.frontRule(piece);
      const words = [];
      if (rule && !rule.round1Glass) {                 // コレクションケース says nothing, as in round 1
        if (rule.merge) words.push(T.tallDoorsNote);
        if (rule.glass === 'top') words.push(T.cupboardNote);
        if (rule.mirror) words.push(rule.mirror === 'left' ? T.mirrorLeftNote : T.mirrorAllNote);
        if (rule.closed) words.push(T.closedVoidsNote);
      }
      if (model.styleOf(shown) === 'vanity' && shown?.partRole === 'mirrorcab') words.push(T.mirrorcabNote);
      setText(frontNote, words.join(''));
      show(frontNote, words.length > 0);
      const look = lookNoteText(piece);
      setText(lookNote, look);
      show(lookNote, !!look);
    }

    // A wagon look's note: what it does, or why it is off (lookOf null while the preset has it); おもちゃ収納's bins.
    // The pieces of 収納のしかたがちがう家具 (design 2026-11-12 §4.2): why a スライド式本棚 or a 折れ戸のクローゼット is drawn
    // plain (its rule does not hold), and what the ふた of a 床板下のふた bed does — or that none of them opens (the
    // drawers take the whole depth: model.lidBedLayout lists every ふた as closed).
    function lookNoteText(f) {
      const pre = model.PRESETS[f?.type] ?? {};
      const preset = pre.look;
      const look = model.lookOf(f);
      if (preset === 'side') return look ? T.sideNote : T.sideOffNote;
      if (preset === 'laundry') return look ? T.laundryNote : T.laundryOffNote;
      if (preset === 'bins') return T.binsNote;
      if (preset === 'slidefront') return look ? '' : T.slideOffNote;
      if (pre.foldDoors === true) return model.foldRule(f) ? '' : T.foldOffNote;
      if (preset === 'corner') return look ? '' : T.cornerOffNote;
      const lids = model.lidBedLayout(f);
      if (!lids || !(lids.lids.length || lids.closed.length)) return '';
      // every ふた shut: one of the top row has no room behind the drawers; one below the top row (data from another
      // copy: here tidyLidRows turns it into a drawer) gets the plain note, which says where a ふた goes
      const shutTop = !lids.lids.length && model.computeCells(f).some((c) => c.row === 0 && lids.closed.includes(c.id));
      return shutTop ? T.lidShutNote : T.lidNote(look === 'tatami' ? '畳' : 'マットレス');
    }

    // A click on the front view opens that row's cells and puts the caret in the cell's name.
    function openCell(cellId) {
      const f = current;
      const row = f && model.normalizeLayout(f.layout).rows.find((r) => r.cells.some((c) => c.id === cellId));
      if (!row) return;
      expanded.add(row.cells[0].id);
      renderCards();
      const card = rows.querySelector(`:scope > [data-key="${CSS.escape(row.cells[0].id)}"]`);
      const cellNode = card?.querySelector(`.ed-cellrow[data-key="${CSS.escape(cellId)}"]`);
      if (!card) return;
      card.classList.remove('is-flash');
      void card.offsetWidth; // restart the highlight
      card.classList.add('is-flash');
      reveal(cellNode || card);
      if (S?.layout === 'desktop') (cellNode?.__label.input ?? card.__kind.select).focus({ preventScroll: true });
    }

    return {
      root: rootEl,
      renderPreview,
      setError,
      reset() {
        expanded.clear();
        hoverKey = null;
        danger = null;
        current = null;
        whole = null;
        shownKey = null;
        setError('');
        rows.replaceChildren();
        rootEl.__deps = null;
      },
      clearDanger() { danger = null; },
      keepOpen(fromKey, toKey) { if (expanded.has(fromKey)) expanded.add(toKey); },
      update(state, f, fresh) {
        const t = layoutTarget(f);
        const c = state.itemCounts[f.id] || {};
        if (!changed(rootEl, [f, c, draft, epoch, t.key]) && !fresh) return;
        if (t.key !== shownKey) {
          // Another part: its own rows, nothing carried over from the one before.
          expanded.clear();
          hoverKey = null;
          danger = null;
          setError('');
          shownKey = t.key;
        }
        whole = f;
        current = t.view;
        counts = c;
        renderSwitcher(t);
        renderPreview();
        renderCards();
      },
    };
  }

  // Front view drawn proportionally from model.computeCells, with row numbers and the W/H dimensions.
  function createPreview(onCell) {
    const shapes = h('span', { class: 'ed-front-shapes' }); // mattress, open space, casters, top board, glass
    const frame = h('div', { class: 'ed-front-frame' }, shapes);
    const nums = h('div', { class: 'ed-front-nums', 'aria-hidden': 'true' });
    const dimW = h('span', { class: 'mono' });
    const dimH = h('span', { class: 'mono' });
    const rootEl = h('div', { class: 'ed-front', 'aria-hidden': 'true' },
      h('div', { class: 'ed-front-fig' },
        h('div', { class: 'ed-front-row' }, nums, frame, h('div', { class: 'ed-front-dim ed-front-dim-h' }, dimH)),
        h('div', { class: 'ed-front-dim ed-front-dim-w' }, dimW)));
    const cellNodes = new Map();
    let shapesSig = '';
    let built = false;
    let shownId = null;

    frame.addEventListener('click', (e) => {
      const node = e.target.closest('[data-c]');
      if (node) onCell(node.dataset.c);
    });

    return {
      root: rootEl,
      update(f, { counts = {}, hoverKey = null, danger = null } = {}) {
        const id = `${f.id}|${f.partKey ?? ''}`;
        if (id !== shownId) {
          // Another piece (or desk part): start over so nothing slides or flashes in from the previous one.
          for (const node of cellNodes.values()) node.remove();
          cellNodes.clear();
          nums.textContent = '';
          built = false;
          shownId = id;
        }
        const { W, H } = frontVars(rootEl, f);
        rootEl.dataset.type = f.type || 'custom';
        rootEl.dataset.style = model.styleOf(f);
        setAttr(rootEl, 'data-look', model.lookOf(f));
        setAttr(rootEl, 'data-voids', voidsOf(model, f));
        setText(dimW, model.formatCm(W));
        setText(dimH, model.formatCm(H));
        const cells = model.computeCells(f);
        const view = frontShapes(model, f, W, H);
        // an open box's front wall, a cell behind a door leaf (a leaf shape has a face and no cell)
        const faces = new Map(view.list.filter((e) => e.cell && e.face).map((e) => [e.cell.id, e.face]));
        const leafOf = new Map(view.list.filter((e) => e.cell && e.leaf).map((e) => [e.cell.id, e.leaf]));
        const rowKeys = [];
        for (const c of cells) if (c.col === 0) rowKeys[c.row] = c.id;
        const seen = new Set();
        for (const c of cells) {
          seen.add(c.id);
          let node = cellNodes.get(c.id);
          if (!node) {
            node = h('span', { class: 'ed-front-cell', 'data-c': c.id },
              h('span', { class: 'ed-front-pull' }), h('span', { class: 'ed-front-label' }));
            if (built) {
              node.classList.add('is-new');
              setTimeout(() => node.classList.remove('is-new'), 1000);
            }
            cellNodes.set(c.id, node);
            frame.append(node);
          }
          node.dataset.kind = c.kind;
          setAttr(node, 'data-face', faces.get(c.id) ?? null);
          setAttr(node, 'data-leaf', leafOf.get(c.id) ?? null);
          placeCell(node, c, W, H);
          const n = c.kind === 'void' ? 0 : counts[c.id] ?? 0;
          const label = c.kind === 'void' ? '' : c.label;
          setText(node.lastChild, label);
          node.classList.toggle('has-label', !!label);
          node.title = c.kind === 'void' ? kindLabel('void') : `${c.label}（${kindLabel(c.kind)}）${n ? `・${n}個` : ''}`;
          const rk = rowKeys[c.row];
          node.classList.toggle('is-hover', !!hoverKey && rk === hoverKey);
          node.classList.toggle('is-danger', !!danger && (danger.rows.has(rk) || danger.cells.has(c.id)));
          if (c.kind === 'door' || c.kind === 'slide') node.dataset.side = c.col > (c.colCount - 1) / 2 ? 'start' : 'end';
          else delete node.dataset.side;
        }
        for (const [id, node] of cellNodes) {
          if (seen.has(id)) continue;
          node.remove();
          cellNodes.delete(id);
        }
        built = true;
        // A bed's mattress above its drawers, the open space under a rack or a wagon, casters, a desk's top board, a
        // glass case's panes, door leaves, a counter, a wagon look's frame or handle, flaps, fold doors, a スライド式本棚's
        // units and rails, tatami (the part boxes are the frame itself here).
        const extra = view.list.filter((e) => e.shape && e.shape !== 'part');
        // (a 折れ戸 pair has a knob side and height without a face)
        const sig = extra.map((e) => `${e.shape}:${e.x0},${e.x1},${e.y0},${e.y1}${e.face || e.side ? `:${e.face}:${e.side}:${e.ky}` : ''}${e.full ? ':full' : ''}`).join(';') + `|${W}x${H}`;
        if (sig !== shapesSig) {
          shapesSig = sig;
          shapes.replaceChildren(...extra.map((e) => {
            const node = h('span', { class: `ed-front-shape ed-front-${e.shape}`, 'data-face': e.face });
            leafAttrs(node, e);
            placeCell(node, e, W, H);
            return node;
          }));
        }
        const rowCount = rowKeys.length;
        for (let r = 0; r < rowCount; r += 1) {
          const c = cells.find((x) => x.row === r);
          const num = nums.children[r] || nums.appendChild(h('span', { class: 'ed-front-num' }));
          setText(num, String(r + 1));
          num.style.top = pct((H - (c.y0 + c.y1) / 2) / H);
          num.classList.toggle('is-hover', !!hoverKey && rowKeys[r] === hoverKey);
        }
        while (nums.children.length > rowCount) nums.lastChild.remove();
        rootEl.classList.toggle('has-rows', rowCount > 1);
      },
      markCell(id, on) {
        cellNodes.get(id)?.classList.toggle('is-hover', on);
      },
    };
  }

  // ------------------------------------------------------------------------------------ layout ops

  function rowSizes(f) {
    const out = [];
    for (const c of model.computeCells(f)) if (c.col === 0) out[c.row] = c.y1 - c.y0;
    return out;
  }

  const rowIndex = (layout, key) => layout.rows.findIndex((r) => r.cells[0]?.id === key);

  function rowByKey(key) {
    const t = layoutTarget();
    return t ? model.normalizeLayout(t.view.layout).rows.find((r) => r.cells[0]?.id === key) ?? null : null;
  }

  // How many things sit in storage cells that a new layout removes or turns into なし.
  function lostItems(f, nextLayout) {
    const after = new Set(model.storageCells({ ...f, layout: nextLayout }).map((c) => c.id));
    const counts = S.itemCounts[f.id] || {};
    let n = 0;
    for (const c of model.storageCells(f)) if (!after.has(c.id)) n += counts[c.id] ?? 0;
    return n;
  }

  // A 床板下のふた bed has its ふた in the top row only (the deck over it is one board): after a change a ふた below it is
  // a drawer (model.tidyLidRows: a ふた row moved down, a row added under a bed of one ふた row). Every other piece keeps
  // its layout as it is.
  const tidied = (f, layout) => (layout && model.styleOf(f) === 'lidbed' ? model.tidyLidRows(layout) : layout);

  // Applies op(layout, view) → layout to what 段と仕切り edits (layoutTarget: the piece, or a desk part with its
  // own rows). Asks first when things would lose their place, then re-applies the op to the latest data (it may
  // have changed meanwhile), validates the whole piece and writes its whole layout.
  async function applyLayout(op, confirmFor) {
    let t = layoutTarget();
    if (!t) return false;
    let next = tidied(t.f, wholeLayout(t, op(t.view.layout, t.view)));
    if (!next) return false;
    const n = lostItems(t.f, next);
    if (n > 0) {
      const text = confirmFor?.(n) ?? {
        title: '区画を変更しますか？',
        body: `${n}個の物が「場所が未設定」になります。`,
        confirmLabel: '変更する',
      };
      const ok = await ui.confirm({ ...text, danger: true });
      furnView.layout.clearDanger();
      t = ok ? layoutTarget() : null;
      next = t ? tidied(t.f, wholeLayout(t, op(t.view.layout, t.view))) : null;
      if (!next) {
        rerender();
        return false;
      }
    }
    const f = t.f;
    const errors = model.validateFurniture({ ...f, layout: next });
    if (errors.length) {
      furnView.layout.setError(errors[0]);
      rerender();
      return false;
    }
    furnView.layout.setError('');
    try {
      await actions.updateFurniture(f.id, { layout: next });
      return true;
    } catch (err) {
      if (err?.code === 'invalid') furnView.layout.setError(err.message);
      else report(err);
      return false;
    } finally {
      rerender();
    }
  }

  // Runs an op on the row with this key (rows are known by their first cell's id, which never changes).
  const onRow = (key, fn) => (layout) => {
    const l = model.normalizeLayout(layout);
    const i = rowIndex(l, key);
    return i < 0 ? null : fn(l, i);
  };

  function setRowKind(key, kind, label) {
    applyLayout(onRow(key, (l, i) => model.setRowKind(l, i, kind)), (n) => ({
      title: '「なし」に変えますか？',
      body: `${label}には${n}個の物が登録されています。「なし」にすると「場所が未設定」になります。`,
      confirmLabel: '「なし」にする',
    }));
  }

  function stepCols(key, delta) {
    const row = rowByKey(key);
    if (!row) return;
    const target = row.cells.length + delta;
    applyLayout(onRow(key, (l, i) => model.setRowColumns(l, i, target)), (n) => ({
      title: '区画を減らしますか？',
      body: `なくなる区画には${n}個の物が登録されています。減らすと「場所が未設定」になります。`,
      confirmLabel: '減らす',
    }));
  }

  function removeRow(key) {
    const t = layoutTarget();
    if (!t) return;
    const layout = model.normalizeLayout(t.view.layout);
    const i = rowIndex(layout, key);
    if (i < 0 || layout.rows.length <= 1) return;
    const neighbour = (layout.rows[i + 1] ?? layout.rows[i - 1]).cells[0].id;
    const hadFocus = root.contains(doc.activeElement);
    applyLayout(onRow(key, (l, j) => model.removeRow(l, j)), (n) => ({
      title: `${i + 1}段目を削除しますか？`,
      body: `この段には${n}個の物が登録されています。削除すると「場所が未設定」になります。`,
      confirmLabel: '削除する',
    })).then((done) => {
      if (!done || !hadFocus) return;
      // The same tool on the row that took this one's place.
      pendingFocus = () => {
        const card = furnView.root.querySelector(`.ed-rows > [data-key="${CSS.escape(neighbour)}"]`);
        if (!card) return furnView.root.querySelector('[data-act="add-row"]');
        return card.__del.disabled ? card.__kind.select : card.__del;
      };
      rerender();
    });
  }

  function moveRow(key, dir, button) {
    applyLayout(onRow(key, (l, i) => model.moveRow(l, i, i + dir))).then(() => {
      if (!button.isConnected) return;
      pendingFocus = () => {
        if (!button.disabled) return button;
        const card = button.closest('.ed-card');
        return card ? (dir < 0 ? card.__down : card.__up) : null;
      };
      rerender();
    });
  }

  function addRow() {
    if (oneRowOnly(selectedF())) return;
    applyLayout((layout) => model.insertRow(layout, model.normalizeLayout(layout).rows.length)).then((done) => {
      if (done) requestAnimationFrame(() => reveal(furnView.root.querySelector('.ed-rows > li:last-child')));
    });
  }

  function evenRows() {
    applyLayout((layout) => {
      const l = model.normalizeLayout(layout);
      for (const r of l.rows) r.h = 1;
      return l;
    });
  }

  function evenCells(key) {
    applyLayout(onRow(key, (l, i) => {
      for (const c of l.rows[i].cells) c.w = 1;
      return l;
    }));
  }

  function setCellKind(cellId, kind) {
    applyLayout((layout) => model.setCellKind(layout, cellId, kind), (n) => ({
      title: '「なし」に変えますか？',
      body: `この区画には${n}個の物が登録されています。「なし」にすると「場所が未設定」になります。`,
      confirmLabel: '「なし」にする',
    }));
  }

  function removeCell(cellId) {
    const t = layoutTarget();
    const row = t && model.normalizeLayout(t.view.layout).rows.find((r) => r.cells.some((c) => c.id === cellId));
    // Removing a row's first cell renames the row (its key); keep its cells open.
    if (row && row.cells[0].id === cellId && row.cells[1]) furnView.layout.keepOpen(cellId, row.cells[1].id);
    applyLayout((layout) => model.removeCell(layout, cellId), (n) => ({
      title: 'この区画を削除しますか？',
      body: `この区画には${n}個の物が登録されています。削除すると「場所が未設定」になります。`,
      confirmLabel: '削除する',
    }));
  }

  function commitCellLabel(cellId, raw) {
    const text = String(raw ?? '').trim();
    if (text.length > L.labelMax) return `区画の名前は${L.labelMax}文字以内にしてください`;
    applyLayout((layout) => model.setCellLabel(layout, cellId, text));
    return undefined;
  }

  // Row height in cm: the rows below give or take the difference (the rows above, for the bottom row).
  function rowHeightLayout(f, key, raw) {
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return { error: T.numberOnly };
    const layout = model.normalizeLayout(f.layout);
    const i = rowIndex(layout, key);
    if (i < 0) return { error: T.generic };
    const sizes = rowSizes(f);
    if (sizes.length <= 1) return { error: T.singleRow };
    const r = redistribute(sizes, i, v, L.minCell);
    if (r.range) return { error: `高さは${rangeText(r.range)}cmの範囲で入力してください` };
    const weights = toWeights(r.sizes, L);
    layout.rows.forEach((row, j) => { row.h = weights[j]; });
    return { layout };
  }

  // Cell width in cm within its row, the same way (cells to the right adjust).
  function cellWidthLayout(f, cellId, raw) {
    const v = parseCm(raw);
    if (!Number.isFinite(v)) return { error: T.numberOnly };
    const layout = model.normalizeLayout(f.layout);
    const ri = layout.rows.findIndex((r) => r.cells.some((c) => c.id === cellId));
    if (ri < 0) return { error: T.generic };
    const row = layout.rows[ri];
    const sizes = model.computeCells(f).filter((c) => c.row === ri).map((c) => c.x1 - c.x0);
    const r = redistribute(sizes, row.cells.findIndex((c) => c.id === cellId), v, L.minCell);
    if (r.range) return { error: `幅は${rangeText(r.range)}cmの範囲で入力してください` };
    const weights = toWeights(r.sizes, L);
    row.cells.forEach((c, j) => { c.w = weights[j]; });
    return { layout };
  }

  function rangeText([lo, hi]) {
    return `${model.formatCm(Math.ceil(lo * 10) / 10)}〜${model.formatCm(Math.floor(hi * 10) / 10)}`;
  }

  // Commits a cm-based layout change: validated now (inline error), re-computed on the latest data when written.
  // `make` works on what 段と仕切り shows: the piece, or the desk part being edited.
  function commitSized(make) {
    const t = layoutTarget();
    if (!t) return T.missing;
    const res = make(t.view);
    if (res.error) return res.error;
    draft = null;
    applyLayout((layout, view) => make({ ...view, layout }).layout ?? null);
    return undefined;
  }

  const commitRowHeight = (key, raw) => commitSized((f) => rowHeightLayout(f, key, raw));
  const commitCellWidth = (cellId, raw) => commitSized((f) => cellWidthLayout(f, cellId, raw));

  function draftLayout(make) {
    const t = layoutTarget();
    const res = t && make ? make(t.view) : null;
    setDraft(res?.layout ? { layout: res.layout } : null);
  }

  // ------------------------------------------------------------------------------------ keyboard

  // The panel control that had the focus when a key was last pressed, until a pointer press (on the 3D view, a list
  // row …). When that key took the control away (disabled, hidden or removed: 幅をそろえる once the widths are even,
  // a deleted 区画), the focus falls to <body>, but the keyboard is still at work in the panel.
  let keyFocus = null;
  const onBody = (t) => t === doc.body || t === doc.documentElement;
  const fellFromPanel = (t) => onBody(t) && !!keyFocus
    && (!keyFocus.isConnected || !!keyFocus.disabled || !keyFocus.getClientRects().length);
  const onPointerDown = () => { keyFocus = null; };

  function onKeyDown(e) {
    if (!onBody(e.target)) keyFocus = e.target?.closest?.('.panel') ? e.target : null;
    if (destroyed || !editing || !S || S.mode !== 'edit') return;
    // 戻す Ctrl+Z (⌘Z), やり直す Ctrl+Shift+Z or Ctrl+Y, where the room is edited (not while typing in a field)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.defaultPrevented && !isComposing(e) && (view === 'shape' || part === 'room')
      && !isTypingTarget(e.target) && !modalOpen() && !flowOpen && ['z', 'y'].includes(String(e.key).toLowerCase())) {
      e.preventDefault();
      const key = String(e.key).toLowerCase();
      if (!e.repeat && (key === 'z' || key === 'y')) (view === 'shape' ? shapeView.undoBar : roomView.undoBar).step(key === 'z' && !e.shiftKey);
      return;
    }
    if (e.defaultPrevented || isComposing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingTarget(e.target) || modalOpen() || flowOpen || !canEdit()) return;
    // The shape view's keys come first: no piece is selected there, and its figure lies inside the panel.
    if (view === 'shape') {
      shapeKey(e);
      return;
    }
    const f = selectedF();
    if (!f) return;
    const arrow = ARROWS[e.key];
    // In the panel the arrows keep their own meaning (scrolling, moving within a control), also once the focused
    // control there went away under the keyboard.
    if (arrow && (e.target?.closest?.('.panel') || fellFromPanel(e.target))) return;
    if (arrow) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      run(actions.moveFurniture(f.id, { x: f.x + arrow[0] * step, z: f.z + arrow[1] * step }));
    } else if (e.code === 'KeyR' || e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      if (!e.repeat) rotate(e.shiftKey ? -90 : 90);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (!e.repeat) deleteFlow();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      deselect();
    }
  }
  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('pointerdown', onPointerDown, true);

  // -------------------------------------------------------------------------------------- render

  // Re-renders with the latest state even when no data changed (a refused edit puts the controls back).
  function rerender() {
    if (rerenderQueued || destroyed) return;
    rerenderQueued = true;
    queueMicrotask(() => {
      rerenderQueued = false;
      epoch += 1;
      if (S) render(S);
    });
  }

  function render(state) {
    if (destroyed || !state) return;
    S = state;
    // the 3D edge's number goes with the room part (edit mode left, 家具, another room)
    if (edgeEdit && (state.mode !== 'edit' || part !== 'room' || !state.room || state.selection.furnitureId)) queueMicrotask(closeEdgeEdit);
    // steps of a piece that is no longer the one picked in the edit mode are saved now
    if (sizeSteps && (state.mode !== 'edit' || state.selection.furnitureId !== sizeSteps.fid)) queueMicrotask(flushSize);
    if (openSteps && (state.mode !== 'edit' || !shapeOpen || openSel !== openSteps.id)) queueMicrotask(flushOpening);
    catalog.update(state); // closes it when the editor goes away (view mode, a read-only room)
    settleBigToast();
    if (state.mode !== 'edit') {
      if (editing) {
        editing = false;
        draft = null;
        furnView.forget();
        leaveShape();
        syncBack();
      }
      syncHandles();
      return;
    }
    editing = true;
    watchShape(state);
    // 部屋の形 stays open while its room is on screen and no piece is picked (a 3D tap on a piece opens its view and
    // drops the draft, design 2026-11-05 §7.8).
    let next = 'message';
    if (state.ready && state.room && canEdit()) {
      if (state.selection.furnitureId) {
        next = 'furniture';
        part = 'furniture'; // a piece picked (a list row, a search, ← from a box) is furniture work
      }
      else next = shapeOpen && state.room.id === shapeRoomId ? 'shape' : 'room';
    }
    if (shapeOpen && next !== 'shape') leaveShape();
    const prev = view;
    if (next !== view) {
      if (view === 'room') roomScroll = root.scrollTop;
      if (view === 'furniture') furnView.clearBoxes(); // no box row stays in the page (the room view counts its rows)
      view = next;
      shell.dataset.view = view;
    }
    renderTop(state);
    show(msgView, view === 'message');
    show(roomView.root, view === 'room');
    show(shapeView.root, view === 'shape');
    show(furnView.root, view === 'furniture');
    if (view === 'message') renderMessage(state);
    else if (view === 'room') roomView.update(state);
    else if (view === 'shape') shapeView.update(state);
    else {
      const before = furnView.fid;
      const f = selectedF();
      furnView.update(state, f);
      if (f && before && before !== f.id && prev === 'furniture') root.scrollTop = 0;
    }
    if (view !== prev) root.scrollTop = view === 'room' ? roomScroll : 0;
    if (pendingFocus) {
      const get = pendingFocus;
      pendingFocus = null;
      const target = get();
      if (target?.isConnected && !target.closest('[hidden]')) target.focus();
    }
    if (pendingReveal) {
      const get = pendingReveal;
      pendingReveal = null;
      const target = get();
      if (target?.isConnected && !target.closest('[hidden]')) inSight(target);
    }
    syncBack();
    syncHandles();
    // the door or window picked here is marked in the 3D view, and can be grabbed there (design 2026-11-18 §2)
    const mark = state.mode === 'edit' && view === 'shape' && openSel ? openSel : null;
    if (mark !== (state.openingPick ?? null)) queueMicrotask(() => { if (!destroyed) actions.markOpening(mark); });
  }

  ui.setEditorBack?.(editorBack);

  return {
    render,
    destroy() {
      destroyed = true;
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('pointerdown', onPointerDown, true);
      ui.setEditorBack?.(null);
      shapeView.plan.destroy();
      closeEdgeEdit();
      shell.remove();
    },
    // Not part of the SPEC contract: for tests and the debug hook. openCatalog() without a section opens the catalog
    // where it was left last time (localStorage). debugPlanPoint(x, z): where a room point is in the open shape view's
    // figure (client px), null elsewhere.
    debugInfo: () => ({ view, part, furnitureId: furnView.fid, editing, catalog: catalog.isOpen(), handles: handlesSent === true }),
    setPart,
    sceneEdit,
    sceneEdgeTap,
    openCatalog: (category) => catalog.open(category),
    pickOpening,
    // the −/+ and arrow steps still waiting, saved now (a grab in 3D starts: main.js sceneCallbacks.onGrabStart)
    flushSteps() {
      flushSize();
      flushOpening();
    },
    debugPlanPoint: (x, z) => (view === 'shape' ? shapeView.plan.toScreen(x, z) : null),
  };
}
