// Controller: owns the single `state` object and the `actions`, and wires store ↔ scene ↔ ui ↔ editor.
// The UI renders at once (loading state); the store, the 3D scene and the editor light up as they arrive.
// A module that fails to load or throws is logged and the rest of the app keeps working.
import * as model from './model.js';
import { createStore } from './store.js';

const ROOM_PREF_KEY = 'shimai.roomId';
const DESKTOP_QUERY = '(min-width: 900px)';
// 横向きのスマホ (design 2026-11-25 A): short and wide, a phone keeps the phone's ways (touch sizes, dialogs, the
// keyboard) but its panel stands on the right, as on a PC (ui.js: the sheet off, the insets on the right)
const SHORT_QUERY = '(orientation: landscape) and (max-height: 540px) and (min-width: 560px) and (pointer: coarse)';
const DARK_QUERY = '(prefers-color-scheme: dark)';
const PENDING_TTL = 15000; // a just-created id stays selectable this long before the store delivers it
const OVERLAY_TTL = 5000;  // an optimistic furniture patch outlives its resolved write at most this long
const GEOMETRY_KEYS = ['x', 'z', 'width', 'depth', 'rotation', 'roomId'];
const NUMERIC_KEYS = ['x', 'z', 'width', 'depth', 'height', 'rotation', 'order', 'y'];
const META_KEYS = ['id', 'createdAt', 'updatedAt'];
const EMPTY_SELECTION = Object.freeze({ furnitureId: null, cellId: null, itemId: null });

// 「壁の棚」 for one piece, 「壁の棚」など3個 for more (the first one named).
const firstOf = (pieces) => `「${model.furnitureName(pieces[0])}」${pieces.length > 1 ? `など${pieces.length}個` : ''}`;

const MSG = {
  notReady: 'まだ読み込み中です。少し待ってから、もう一度お試しください。',
  readOnly: '閲覧のみのため、変更できません。',
  readOnlyEdit: '閲覧のみのため、編集モードは使えません。',
  revoked: 'データを利用できなくなりました。ページを開き直してください。',
  noRoom: '先に部屋を作ってください。',
  lastRoom: '部屋が1つしかないため、削除できません。',
  roomMissing: 'この部屋は見つかりませんでした。',
  furnitureMissing: 'この家具は見つかりませんでした。ほかの画面で削除された可能性があります。',
  templateMissing: 'このマイ家具は見つかりませんでした。ほかの画面で削除された可能性があります。',
  itemMissing: 'この物は見つかりませんでした。ほかの画面で削除された可能性があります。',
  placeMissing: 'しまう場所（引き出しや棚）を選び直してください。',
  loadFailed: 'データを読み込めませんでした。通信状態を確認して、ページを再読み込みしてください。',
  sceneFailed: '3D表示を読み込めませんでした。一覧からは今までどおり使えます。',
  uiFailed: '画面の読み込みに失敗しました。ページを再読み込みしてください。',
  generic: 'うまくいきませんでした。もう一度お試しください。',
  roomTooSmall: '家具が入らなくなるため、部屋をこの大きさにはできません。',
  shapeTooSmall: (name) => `「${name}」が入らなくなるため、部屋をこの形にはできません。`,
  sizeInShape: 'この部屋の大きさは「形を直す」で変えてください。',
  openingsTooSmall: 'ドアや窓が入らなくなるため、部屋をこの大きさにはできません。',
  openingMissing: 'このドア・窓は見つかりませんでした。ほかの画面で削除された可能性があります。',
  pieceTooBig: (room) => `部屋（横幅${model.formatCm(room.width)}cm・奥行き${model.formatCm(room.depth)}cm）に収まらない大きさです。`,
  pieceTooBigShape: 'この部屋の形に収まらない大きさです。',
  pieceTooTall: '天井に届く高さです。',
  pieceBlocked: '端か、となりの物に当たります。',
  turnTooBig: 'この向きにすると部屋に収まりません。',
  noSpaceOnTop: (s) => `「${s}」の上に空いている場所がないため、載せられません。`,
  turnTooBigTop: (s) => `この向きにすると「${s}」の天板からはみ出します。`,
  loweredToFloor: (names, s) => `${names}は「${s}」の上に載らなくなったため、床に下ろしました。`,
  noSpaceInCell: (s, c) => `「${s}」の「${c}」に空いている場所がないため、置けません。`,
  turnTooBigCell: (s, c) => `この向きにすると「${s}」の「${c}」に入りません。`,
  outOfCell: (names, s) => `${names}は「${s}」の中に入らなくなったため、床に出しました。`,
  ceilingToFloor: (names) => `天井が低くなったため、${names}を床に下ろしました。`,
  // After 天井を斜めに: the pieces whose top is above the sloped ceiling over them (told, never moved).
  ceilingHit: (pieces) => `${firstOf(pieces)}が斜めの天井にぶつかっています。`,
  dropHit: (pieces) => `${firstOf(pieces)}が下がり天井にぶつかっています。`,
  slopeTwice: '1つの壁に斜めの天井は1つまでです',
  // A piece hanging on a wall (or resting on nothing above the floor), lowered under a lower ceiling; with boxes taken
  // down from a top by the same ceiling, one sentence says both.
  ceilingLowered: (pieces) => `天井が低くなったため、${firstOf(pieces)}を下げました。`,
  ceilingBoth: (names, pieces) => `天井が低くなったため、${names}を床に下ろし、${firstOf(pieces)}を下げました。`,
  yNumberOnly: '床からの高さを数字で入力してください。',
  angleNumberOnly: '数字で入力してください。',
  raiseHolding: (name) => `「${name}」の上や中に箱などがあるため、床から浮かせられません。`,
  busy: '操作が集中しています。少し待ってから、もう一度お試しください。',
  // Files (downloads.save outcomes, backups read and put back).
  savePromptOpen: '保存の確認がすでに開いています。閉じてから、もう一度お試しください。',
  saveTooLarge: 'ファイルが大きすぎるため、保存できませんでした。',
  saveUnavailable: 'この画面ではファイルを保存できません。',
  saveFailed: 'ファイルを保存できませんでした。もう一度お試しください。',
  notBackup: 'しまいどころのバックアップではないため、読み込めませんでした。',
  backupTooNew: 'このバックアップは新しい版のしまいどころで作られたため、読み込めませんでした。ページを再読み込みしてから、もう一度お試しください。',
  backupTooLarge: 'ファイルが大きすぎるため、読み込めませんでした。',
  fileUnreadable: 'ファイルを読み込めませんでした。もう一度お試しください。',
  // A restore that stopped part way: how far it got, and what to do before the same file again finishes the rest.
  restoreStopped: (total, done, code) => {
    const head = `${total}件のうち${done}件を戻しました。`;
    switch (STOP_CAUSES.get(code)) {
      case 'wait': return `${head}少し待ってから、同じファイルでもう一度戻すと、残りもそろいます。`;
      case 'full': return `${head}保存容量がいっぱいです。不要な物や写真を削除してから、同じファイルでもう一度戻すと、残りもそろいます。`;
      case 'revoked': return `${head}データを利用できなくなりました。ページを開き直してから、同じファイルでもう一度戻すと、残りもそろいます。`;
      case 'auth': return `${head}ログイン状態を確認できませんでした。ページを再読み込みしてから、同じファイルでもう一度戻すと、残りもそろいます。`;
      case 'readOnly': return `${head}閲覧のみのため、変更できません。`;
      default: return `${head}通信状態を確認して、同じファイルでもう一度戻すと、残りもそろいます。`;
    }
  },
};
// Error code → why a restore stopped (anything else: the connection). The db's resource_exhausted is its own "too
// many at once", like the assets store's rate_limited; quota_or_state is the photo store being full; upstream_auth is
// the photo store no longer knowing who is signed in (a reload or a new sign-in mends it).
const STOP_CAUSES = new Map([
  ['rate_limited', 'wait'], ['resource_exhausted', 'wait'],
  ['quota_exceeded', 'full'], ['quota_or_state', 'full'],
  ['revoked', 'revoked'], ['upstream_auth', 'auth'],
  ['not_granted', 'readOnly'], ['capability_disabled', 'readOnly'], ['capability_removed', 'readOnly'], ['read_only', 'readOnly'],
]);

// ------------------------------------------------------------------------------------------- state

const state = {
  ready: false,
  roomHistory: { undo: 0, redo: 0 }, // 戻す・やり直す of the room shown: the steps there are
  storeKind: 'db',            // 'db' | 'local'
  storePersistent: true,      // false: local mode without working localStorage (lost on reload)
  canWrite: true,
  canUpload: true,
  canDownload: null,          // files can be saved: null until claude.use('downloads') answers, then true / false
  revoked: false,
  live: true,                 // false while live updates from the db are down (the store keeps retrying)
  loadError: null,            // Japanese message when the data could not be loaded
  sceneStatus: 'loading',     // 'loading' | 'ready' | 'failed'
  rooms: [], furniture: [], items: [], // all rooms; furniture includes optimistic edits in flight
  templates: [],              // マイ家具: saved pieces to add again (SPEC §13.4), oldest first
  roomId: null,
  mode: 'view',
  selection: EMPTY_SELECTION,
  openingPick: null,          // the door or window picked in the edit mode (actions.markOpening)
  picked: null,               // { id, n }: the piece the person picked last through selectFurniture (ui.js autoSnap)
  query: '',
  layout: 'mobile',
  short: false,               // a phone on its side (SHORT_QUERY): the PC's layout, narrower
  theme: 'light',
  cameraPreset: 'perspective',
  // Derived on every change (read-only):
  room: null,                 // current room record
  roomFurniture: [],          // furniture of the current room
  roomItems: [],              // items shown in the current room (by their furniture's room, else item.roomId)
  itemCounts: {},             // model.itemCounts(items)
  searchResults: [],          // model.searchItems(items, furniture, query) over ALL rooms
  searchHits: [],             // [{furnitureId, cellId}] of results in the current room (fed to the scene)
};

let store = null;
let scene = null;
let ui = null;
let editor = null;
let appEl = null;
let storeData = { ready: false, rooms: [], furniture: [], items: [], templates: [] };
let removingSamples = null;   // the running removeSampleItems() pass
let downloads = null;         // claude.use('downloads') once it answered with a namespace
let downloadsAnswer = Promise.resolve(); // startDownloads() while it has not answered (a save pressed meanwhile waits)
let backupLoading = null;     // import('./backup.js') (and with it js/zip.js), started on first use
let backupTries = 0;
let restoring = false;        // a restoreBackup() run is going on
let cameraIntent = null;      // 'focus' | 'overview' | 'overview-instant': consumed by the next scene sync
let insets = { top: 0, right: 0, bottom: 0, left: 0 };
let insetsKey = '0,0,0,0';
let pushed = {};
let renderQueued = false;
const pendingIds = new Map(); // id → expiry (ms)
const toastQueue = [];

// --------------------------------------------------------------------------------------- utilities

const fail = (code, message, extra) => Object.assign({ code, message }, extra);

function safely(label, fn) {
  try {
    return fn();
  } catch (err) {
    console.error(`[main] ${label} failed`, err);
    return undefined;
  }
}

function notify(message, kind = 'info') {
  if (!message) return;
  if (!ui?.toast) {
    toastQueue.push([message, kind]);
    return;
  }
  safely('ui.toast', () => ui.toast(message, { kind }));
}

function reportError(err) {
  if (!err?.code) console.error('[main]', err);
  notify(err?.message || MSG.generic, 'error');
}

function readPref(key) {
  try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
}

function writePref(key, value) {
  try {
    if (value == null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, value);
  } catch { /* per-viewer convenience only */ }
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => deepEqual(a[k], b[k]));
}

// Strips record metadata and turns numeric strings from inputs into numbers ('' → NaN → validation error).
function cleanPatch(patch) {
  const out = JSON.parse(JSON.stringify(patch ?? {}));
  for (const k of META_KEYS) delete out[k];
  for (const k of NUMERIC_KEYS) {
    if (typeof out[k] === 'string') out[k] = out[k].trim() === '' ? NaN : Number(out[k]);
  }
  return out;
}

const round1 = (v) => Math.round(v * 10) / 10;
// To 1e-6, as js/model.js keeps corners (+ 0 turns -0 into 0); anything but a number is kept, for the check to refuse.
const round6 = (v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 + 0 : v);
const px = (v) => (Number.isFinite(+v) ? Math.max(0, Math.round(+v)) : 0);

function matchMediaSafe(query) {
  try { return globalThis.matchMedia?.(query) ?? null; } catch { return null; }
}

function onMediaChange(mq, fn) {
  if (!mq) return;
  if (mq.addEventListener) mq.addEventListener('change', fn);
  else mq.addListener?.(fn);
}

// ---------------------------------------------------------------------------------------- lookups

const findRoom = (id) => (id ? state.rooms.find((r) => r.id === id) ?? null : null);
const findFurniture = (id) => (id ? state.furniture.find((f) => f.id === id) ?? null : null);
const findItem = (id) => (id ? state.items.find((i) => i.id === id) ?? null : null);
const findTemplate = (id) => (id ? state.templates.find((t) => t.id === id) ?? null : null);

// A room's doors and windows are one field, written whole, and `state` hears of a write with its snapshot, which can
// come after the write is done. So the actions that write them (addOpening, updateOpening, removeOpening, and
// updateRoom and setRoomShape, which move them) take turns per room (roomTurn), read the room with what this page
// wrote last while `state` has not moved since (draftRoom) and write through writeRoom, which notes it.
const histories = new Map(); // room id → { undo: [step], redo: [step] } (戻す・やり直す, below the actions)
const roomTails = new Map(); // room id → the end of its last turn
const roomDrafts = new Map(); // room id → { seen: the room in `state` when the write was done (JSON), room: with the write }
function roomTurn(id, run) {
  const turn = (roomTails.get(id) ?? Promise.resolve()).then(run);
  const tail = turn.then(() => {}, () => {}).then(() => { if (roomTails.get(id) === tail) roomTails.delete(id); });
  roomTails.set(id, tail);
  return turn;
}
function draftRoom(id) {
  const room = findRoom(id);
  const draft = roomDrafts.get(id);
  if (!draft) return room;
  if (room && JSON.stringify(room) === draft.seen) return draft.room;
  roomDrafts.delete(id);
  return room;
}
async function writeRoom(id, room, patch) {
  await store.updateRoom(id, patch);
  const now = findRoom(id);
  // (a field written as null is none, as the store keeps it: 戻す writes back the fields a room had not)
  const draft = { ...room, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === null) delete draft[k];
  if (now) roomDrafts.set(id, { seen: JSON.stringify(now), room: draft });
  else roomDrafts.delete(id);
}

function expectId(id) {
  pendingIds.set(id, Date.now() + PENDING_TTL);
  setTimeout(refresh, PENDING_TTL + 50);
}

function isPending(id) {
  const until = pendingIds.get(id);
  return until != null && until > Date.now();
}

function prunePending() {
  if (!pendingIds.size) return;
  const now = Date.now();
  const known = new Set();
  for (const list of [storeData.rooms, storeData.furniture, storeData.items]) for (const r of list) known.add(r.id);
  for (const [id, until] of pendingIds) if (until <= now || known.has(id)) pendingIds.delete(id);
}

// Where an item really is: its furniture's room and a storage cell, or nulls for 場所が未設定.
function itemLocation(item) {
  const f = findFurniture(item?.furnitureId);
  if (!f) return { roomId: item?.roomId ?? null, furnitureId: null, cellId: null };
  const cell = model.findCell(f, item.cellId);
  return { roomId: f.roomId ?? null, furnitureId: f.id, cellId: cell && cell.kind !== 'void' ? cell.id : null };
}

function initialRoomId() {
  const rooms = model.sortRooms(state.rooms);
  const pref = readPref(ROOM_PREF_KEY);
  return rooms.find((r) => r.id === pref)?.id ?? rooms[0]?.id ?? null;
}

// ---------------------------------------------------------------- optimistic furniture writes

// Furniture edits show at once (keyboard nudges, drags, layout edits) and bursts are coalesced into one
// write per document at a time; the overlay is dropped once the store delivers the same values.
const overlay = new Map();       // furnitureId → { patch, settledAt }
const batches = new Map();       // furnitureId → { patch, promise, resolve, reject } not yet sent
const flushing = new Set();
let overlayVersion = 0;
// Sizes being stepped with − / + (design 2026-11-15 §1): shown over the overlay, never written (the editor saves
// them through updateFurniture once the steps stop, then drops them).
const previews = new Map();      // furnitureId → { width?, depth?, height?, x?, z? }
// A door or window being moved (design 2026-11-18 §2): roomId → { id, patch: { offset, sill } }, shown over the room,
// never written (the mover saves it through updateOpening when it lets go).
const openingPreviews = new Map();
// what a door or window moved or resized in 3D changes (design 2026-11-18 §2, 2026-11-19 §3)
const OPENING_KEYS = ['offset', 'sill', 'width', 'height'];
let grabRoomId = null; // the room a door or window was grabbed in (sceneCallbacks.onGrabStart)

function writeFurniture(id, patch) {
  const frozen = model.deepFreeze(JSON.parse(JSON.stringify(patch)));
  const o = overlay.get(id) ?? { patch: {}, settledAt: null };
  o.patch = { ...o.patch, ...frozen };
  o.settledAt = null;
  overlay.set(id, o);
  overlayVersion += 1;
  let batch = batches.get(id);
  if (!batch) {
    batch = { patch: {} };
    batch.promise = new Promise((resolve, reject) => { batch.resolve = resolve; batch.reject = reject; });
    batches.set(id, batch);
  }
  Object.assign(batch.patch, frozen);
  if (!flushing.has(id)) flushFurniture(id);
  refresh();
  return batch.promise;
}

async function flushFurniture(id) {
  flushing.add(id);
  let failed = false;
  try {
    while (batches.has(id)) {
      const batch = batches.get(id);
      batches.delete(id);
      try {
        await store.updateFurniture(id, batch.patch);
        failed = false;
        batch.resolve();
      } catch (err) {
        failed = true;
        batch.reject(err);
      }
    }
  } finally {
    flushing.delete(id);
    const o = overlay.get(id);
    if (o) {
      if (failed) overlay.delete(id); // show the stored truth again
      else {
        o.settledAt = Date.now();
        setTimeout(refresh, OVERLAY_TTL + 50);
      }
      overlayVersion += 1;
    }
    refresh();
  }
}

function pruneOverlay() {
  if (!overlay.size) return;
  const now = Date.now();
  for (const [id, o] of overlay) {
    if (flushing.has(id) || batches.has(id)) continue;
    const rec = storeData.furniture.find((f) => f.id === id);
    const delivered = rec && Object.keys(o.patch).every((k) => deepEqual(rec[k], o.patch[k]));
    if (delivered || !rec || (o.settledAt != null && now - o.settledAt > OVERLAY_TTL)) {
      overlay.delete(id);
      overlayVersion += 1;
    }
  }
}

// Furniture resting on another piece's top (restsOn) or standing in one of its cells (restsIn as well): the writes
// that keep it there, or put it on the floor. They read the furniture as shown, so a burst of edits builds on the
// edits still in flight.

// Writes only the fields of `patch` that differ from the piece as shown.
function writeChanges(id, patch) {
  const f = findFurniture(id);
  const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => !deepEqual(f?.[k], v)));
  return Object.keys(changed).length ? writeFurniture(id, changed) : Promise.resolve();
}

// The pieces on `support` and in its cells follow it to `next` ({ x, z, rotation? }) and keep their spot there.
function carryWrites(support, next) {
  const children = model.childrenOf(support, state.furniture);
  return model.carryChildren(support, next, children).map(({ id, ...pose }) => writeChanges(id, pose));
}

// Where f goes on the top of `support` near (x, z): onto the top, and to the nearest free spot there when it would
// overlap another piece on it (refused when there is none).
function spotOnTop(f, support, x, z) {
  const p = model.clampOnTop(f, support, x, z);
  const probe = { ...f, ...p, restsOn: support.id, restsIn: null };
  if (!model.childrenOf(support, state.furniture).some((o) => model.conflicts(probe, o, state.furniture))) return p;
  const spot = model.findSpotOnTop(state.furniture, support, probe, p);
  if (!spot) throw invalid([MSG.noSpaceOnTop(model.furnitureName(support))]);
  return spot;
}

// Where f goes in `cell` of `support` near (x, z): inside the cell, and to the nearest free spot there when it would
// overlap another piece in that cell (refused when there is none).
function spotInCell(f, support, cell, x, z) {
  const p = model.clampInCell(f, support, cell, x, z);
  const probe = { ...f, ...p, restsOn: support.id, restsIn: cell.id };
  const others = model.cellChildrenOf(support, cell.id, state.furniture);
  if (!others.some((o) => model.conflicts(probe, o, state.furniture))) return p;
  const spot = model.findSpotInCell(state.furniture, support, cell, probe, p);
  if (!spot) throw invalid([MSG.noSpaceInCell(model.furnitureName(support), cell.label)]);
  return spot;
}

// A piece going onto or into another one stands where that holds it: a height above the floor of its own (`y`, a piece
// resting on nothing) goes with it, so it never floats when it comes down again.
const landed = (f) => (f?.y ? { y: 0 } : {});

// Puts pieces on the floor, each at the free spot nearest to where it is. `list` is the room as it will be (a support
// at its new size, or without the support being deleted); each piece put down is in the way of the next ones.
function lowerToFloor(pieces, room, list) {
  let around = list;
  return pieces.map((c) => {
    const free = { ...c, restsOn: null, restsIn: null, ...landed(c) };
    const spot = room ? model.findFreeSpot(around, room, free, { x: c.x, z: c.z }) : { x: c.x, z: c.z };
    const down = { ...free, ...spot };
    around = around.map((o) => (o.id === c.id ? down : o));
    return writeChanges(c.id, { restsOn: null, restsIn: null, x: down.x, z: down.z, rotation: down.rotation, ...landed(c) });
  });
}

// After a support changed (`next`, already inside the room) the pieces on it and in it follow; those that no longer
// fit on its top, would hit the ceiling or find no free spot left there go down to the floor, and so do those whose
// cell is gone, holds no boxes any more or has become too small for them, or has no free spot left. Unchanged, it
// puts right what a failed write left behind. The one notice is the caller's to give once every write went through.
// `from` is the pose they are carried from (the support's own unless the caller says otherwise): they move as far as
// the support went from there.
function childrenFollow(support, next, room, from = support) {
  const children = model.childrenOf(support, state.furniture);
  if (!children.length) return { writes: [], notice: null };
  const carried = new Map(model.carryChildren(from, next, children).map((p) => [p.id, p]));
  const list = state.furniture.filter((o) => o.roomId === next.roomId).map((o) => (o.id === support.id ? next : o));
  const writes = [];
  const kept = [];
  const lowered = [];
  const evicted = [];
  for (const c of children) {
    const moved = { ...c, ...carried.get(c.id) };
    const { x, z } = moved;
    // Pulled in, it may run into a piece kept in the same place before it: the nearest free spot there, else the floor.
    const beside = kept.filter((o) => o.restsIn === c.restsIn);
    const blocked = (q) => !!q && beside.some((o) => model.overlaps({ ...moved, ...q }, o));
    let p;
    if (c.restsIn) {
      // In a cell: the one of the same id in `next`, while it is there, holds boxes and has room for the piece.
      const cell = model.findCell(next, c.restsIn);
      p = model.cellPlacementProblem(moved, next, cell, list) ? null : model.clampInCell(moved, next, cell, x, z);
      if (blocked(p)) p = model.findSpotInCell(beside, next, cell, moved, p);
    } else {
      p = model.placementProblem(moved, next, room, list) ? null : model.clampOnTop(moved, next, x, z);
      if (blocked(p)) p = model.findSpotOnTop(beside, next, moved, p);
    }
    if (!p) (c.restsIn ? evicted : lowered).push(moved);
    else {
      kept.push({ ...moved, ...p });
      writes.push(writeChanges(c.id, { ...p, rotation: moved.rotation }));
    }
  }
  if (lowered.length || evicted.length) writes.push(...lowerToFloor([...lowered, ...evicted], room, list));
  const S = model.furnitureName(next);
  const notice = (lowered.length ? MSG.loweredToFloor(quoted(lowered), S) : '')
    + (evicted.length ? MSG.outOfCell(quoted(evicted), S) : '');
  return { writes, notice: notice || null };
}

const quoted = (pieces) => pieces.map((f) => `「${model.furnitureName(f)}」`).join('');

// ------------------------------------------------------------------------------ derive + reconcile

const memo = {};

function derive() {
  if (memo.rawFurniture !== storeData.furniture || memo.overlayVersion !== overlayVersion) {
    memo.rawFurniture = storeData.furniture;
    memo.overlayVersion = overlayVersion;
    state.furniture = overlay.size || previews.size
      ? storeData.furniture.map((f) => {
        if (!overlay.has(f.id) && !previews.has(f.id)) return f;
        return Object.freeze({ ...f, ...(overlay.get(f.id)?.patch ?? {}), ...(previews.get(f.id) ?? {}) });
      })
      : storeData.furniture;
  }
  state.rooms = storeData.rooms;
  state.items = storeData.items;
  state.templates = storeData.templates ?? [];
  state.room = findRoom(state.roomId);
  {
    const h = histories.get(state.roomId);
    const undo = h?.undo.length ?? 0;
    const redo = h?.redo.length ?? 0;
    if (state.roomHistory?.undo !== undo || state.roomHistory?.redo !== redo) state.roomHistory = { undo, redo };
  }
  const opv = state.room ? openingPreviews.get(state.room.id) : null;
  if (opv && Array.isArray(state.room.openings)) {
    state.room = Object.freeze({ ...state.room, openings: state.room.openings.map((o) => (o?.id === opv.id ? { ...o, ...opv.patch } : o)) });
  }

  if (memo.byIdSource !== state.furniture) {
    memo.byIdSource = state.furniture;
    memo.byId = new Map(state.furniture.map((f) => [f.id, f]));
  }
  if (memo.rfSource !== state.furniture || memo.rfRoom !== state.roomId) {
    memo.rfSource = state.furniture;
    memo.rfRoom = state.roomId;
    state.roomFurniture = state.furniture.filter((f) => f.roomId === state.roomId);
  }
  if (memo.riItems !== state.items || memo.riFurniture !== state.furniture || memo.riRoom !== state.roomId || memo.riRooms !== state.rooms) {
    memo.riItems = state.items;
    memo.riFurniture = state.furniture;
    memo.riRoom = state.roomId;
    memo.riRooms = state.rooms;
    const known = new Set(state.rooms.map((r) => r.id));
    state.roomItems = state.roomId == null ? [] : state.items.filter((i) => {
      const r = model.effectiveRoomId(i, memo.byId);
      return r === state.roomId || !known.has(r); // items of a vanished room stay findable here
    });
  }
  if (memo.countItems !== state.items) {
    memo.countItems = state.items;
    state.itemCounts = model.itemCounts(state.items);
  }
  if (memo.sItems !== state.items || memo.sFurniture !== state.furniture || memo.sQuery !== state.query) {
    memo.sItems = state.items;
    memo.sFurniture = state.furniture;
    memo.sQuery = state.query;
    state.searchResults = state.query.trim() ? model.searchItems(state.items, memo.byId, state.query) : [];
  }
  if (memo.hResults !== state.searchResults || memo.hRoomFurniture !== state.roomFurniture) {
    memo.hResults = state.searchResults;
    memo.hRoomFurniture = state.roomFurniture;
    const inRoom = new Map(state.roomFurniture.map((f) => [f.id, f]));
    const seen = new Set();
    const hits = [];
    for (const { item } of state.searchResults) {
      const f = inRoom.get(item.furnitureId);
      const cell = f && model.findCell(f, item.cellId);
      if (!cell || cell.kind === 'void' || seen.has(`${f.id}/${cell.id}`)) continue;
      seen.add(`${f.id}/${cell.id}`);
      hits.push({ furnitureId: f.id, cellId: cell.id });
    }
    state.searchHits = hits;
  }
}

// Keeps roomId and selection pointing at things that exist (ids just created by us get a grace period).
function reconcile() {
  if (!state.ready) return;
  if (!findRoom(state.roomId) && !isPending(state.roomId)) {
    const next = initialRoomId();
    if (next !== state.roomId) {
      state.roomId = next;
      state.selection = EMPTY_SELECTION;
      cameraIntent = 'overview-instant';
      derive();
    }
  }
  const sel = state.selection;
  let { furnitureId, cellId, itemId } = sel;
  const item = findItem(itemId);
  if (itemId && !item && !isPending(itemId)) itemId = null;
  if (item) {
    // The item screen follows the item when it is moved (here or on another device).
    const loc = itemLocation(item);
    const here = loc.furnitureId ? loc.roomId === state.roomId : true;
    furnitureId = here ? loc.furnitureId : null;
    cellId = here ? loc.cellId : null;
  }
  if (furnitureId) {
    const f = state.roomFurniture.find((x) => x.id === furnitureId);
    if (!f && !isPending(furnitureId)) {
      furnitureId = null;
      cellId = null;
    } else if (f && cellId) {
      const cell = model.findCell(f, cellId);
      if (!cell || cell.kind === 'void') cellId = null;
    }
  } else {
    cellId = null;
  }
  if (furnitureId !== sel.furnitureId || cellId !== sel.cellId || itemId !== sel.itemId) {
    state.selection = { furnitureId, cellId, itemId };
    if (state.mode === 'view') {
      // The camera follows an item moved to another piece, and leaves a piece that is gone.
      if (furnitureId && furnitureId !== sel.furnitureId) cameraIntent ??= 'focus';
      else if (sel.furnitureId && !furnitureId) cameraIntent ??= 'overview';
    }
  }
}

function refresh() {
  prunePending();
  pruneOverlay();
  derive();
  reconcile();
  derive();
  syncDom();
  scheduleRender();
}

// ------------------------------------------------------------------------------------- rendering

function syncDom() {
  if (!appEl) return;
  const d = appEl.dataset;
  if (d.mode !== state.mode) d.mode = state.mode;
  if (d.layout !== state.layout) d.layout = state.layout;
  if (state.short !== ('short' in d)) {
    if (state.short) d.short = '';
    else delete d.short;
  }
  const ready = String(state.ready);
  if (d.ready !== ready) d.ready = ready;
  if (d.scene !== state.sceneStatus) d.scene = state.sceneStatus;
}

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  queueMicrotask(flush);
}

function flush() {
  renderQueued = false;
  syncScene();
  if (ui) safely('ui.render', () => ui.render(state));
  if (editor) safely('editor.render', () => editor.render(state));
}

function syncScene() {
  if (!scene) return;
  const intent = cameraIntent;
  cameraIntent = null;
  const push = (key, value, fn) => {
    if (pushed[key] === value) return;
    pushed[key] = value;
    safely(`scene.${fn}`, () => scene[fn](value));
  };
  push('theme', state.theme, 'setTheme');
  push('room', state.room, 'setRoom');
  push('furniture', state.roomFurniture, 'setFurniture');
  push('mode', state.mode, 'setMode');
  push('openingPick', state.mode === 'edit' ? state.openingPick : null, 'setOpeningPick');
  push('preset', state.cameraPreset, 'setCameraPreset');
  const hitsKey = state.searchHits.map((h) => `${h.furnitureId}/${h.cellId}`).join('|');
  if (pushed.hitsKey !== hitsKey) {
    pushed.hitsKey = hitsKey;
    safely('scene.setSearchHits', () => scene.setSearchHits(state.searchHits));
  }
  const { furnitureId, cellId } = state.selection;
  const selKey = `${furnitureId}|${cellId}`;
  if (pushed.selKey !== selKey || intent === 'focus') {
    pushed.selKey = selKey;
    safely('scene.setSelection', () => scene.setSelection({ furnitureId, cellId }, { focus: intent === 'focus' }));
  }
  if (intent === 'overview' || intent === 'overview-instant') {
    safely('scene.focusOverview', () => scene.focusOverview({ animate: intent === 'overview' }));
  }
}

// -------------------------------------------------------------------------------------- selection

function select(sel, intent = null) {
  state.selection = {
    furnitureId: sel.furnitureId ?? null,
    cellId: sel.cellId ?? null,
    itemId: sel.itemId ?? null,
  };
  if (intent) cameraIntent = intent;
  refresh();
}

// The camera follows the selection only in view mode; edit mode just outlines it (SPEC §7).
const focusIntent = () => (state.mode === 'view' ? 'focus' : null);

function goOverview() {
  select(EMPTY_SELECTION, state.mode === 'view' ? 'overview' : null);
}

function setRoom(roomId) {
  if (!roomId || roomId === state.roomId) return;
  state.roomId = roomId;
  state.selection = EMPTY_SELECTION;
  cameraIntent = 'overview-instant';
  writePref(ROOM_PREF_KEY, roomId);
  refresh();
}

function showItem(item, alwaysFocus) {
  const loc = itemLocation(item);
  if (loc.roomId && loc.roomId !== state.roomId && findRoom(loc.roomId)) setRoom(loc.roomId);
  const moved = loc.furnitureId !== state.selection.furnitureId || loc.cellId !== state.selection.cellId;
  let intent = null;
  if (loc.furnitureId && (alwaysFocus || moved)) intent = focusIntent();
  else if (!loc.furnitureId && alwaysFocus && state.selection.furnitureId) intent = 'overview';
  select({ furnitureId: loc.furnitureId, cellId: loc.cellId, itemId: item.id }, intent);
}

// ------------------------------------------------------------------------------------- writes

function requireWritable() {
  if (!store || !state.ready) throw fail('not_ready', MSG.notReady);
  if (state.revoked) throw fail('revoked', MSG.revoked);
  if (!state.canWrite) throw fail('read_only', MSG.readOnly);
}

function invalid(errors) {
  return fail('invalid', errors[0], { errors });
}

async function deletePhotos(items) {
  for (const it of items) {
    if (!it?.photo) continue;
    await store.deletePhoto(it.photo).catch((err) => console.warn('[main] photo was not deleted', it.photo, err));
  }
}

// Furniture + storage cell for an item; null place = 場所が未設定. Unchanged orphan places are kept.
function resolvePlace(furnitureId, cellId, existing) {
  if (!furnitureId) return { roomId: null, furnitureId: null, cellId: null };
  const f = findFurniture(furnitureId);
  if (!f) {
    if (existing && existing.furnitureId === furnitureId && existing.cellId === cellId) {
      return { roomId: existing.roomId ?? null, furnitureId, cellId };
    }
    throw fail('invalid', MSG.placeMissing);
  }
  const cell = model.findCell(f, cellId);
  if (!cell || cell.kind === 'void') {
    if (existing && existing.furnitureId === furnitureId && existing.cellId === cellId) {
      return { roomId: f.roomId ?? null, furnitureId, cellId };
    }
    throw fail('invalid', MSG.placeMissing);
  }
  return { roomId: f.roomId ?? null, furnitureId: f.id, cellId: cell.id };
}

// model.uniqueName kept within the name limit: a long name gives up its last characters for the " 2".
function fitName(base, names) {
  const max = model.LIMITS.nameMax;
  let chars = Array.from(String(base ?? '').trim());
  let name = model.uniqueName(chars.join(''), names);
  while (name.length > max && chars.length > 1) {
    chars = chars.slice(0, -1);
    name = model.uniqueName(chars.join('').trim(), names);
  }
  return name;
}

// New furniture data for addFurniture: a preset key, or { template: id } (マイ家具) with fresh cell ids and a name
// no other piece in the room has.
function newPiece(type, room) {
  if (!type || typeof type !== 'object') {
    // a 突っ張りハンガーラック (preset `ceiling: true`, design 2026-11-18 §2) reaches its room's ceiling
    const tall = model.PRESETS[type]?.ceiling === true && Number.isFinite(+room.height) && +room.height > 0
      ? { height: Math.min(model.LIMITS.dimMax, Math.max(model.LIMITS.dimMin, +room.height)) } : {};
    return model.createFurniture(type, { roomId: room.id, ...tall });
  }
  const t = findTemplate(type.template);
  if (!t) throw fail('not_found', MSG.templateMissing);
  const f = model.furnitureFromTemplate(t, { roomId: room.id });
  f.name = fitName(f.name, state.roomFurniture.map((x) => x.name));
  return f;
}

// The db merges nested objects on update, so a layout key the new layout no longer has (a desk's `desk` sizes
// once 上棚 / サイドラック / L字 are gone) would survive the write; null replaces it (normalizeLayout drops it again).
function replacingLayout(before, layout) {
  if (!before || typeof before !== 'object' || Array.isArray(before)) return layout;
  const out = { ...layout };
  for (const k of Object.keys(before)) if (!(k in out)) out[k] = null;
  return out;
}

// A desk part that makes the piece wider or deeper (サイドラック, L字) leaves the desk top where it was, so the piece
// grows on that part's side rather than around its centre (the room then pushes it back from a wall); so does a bed's
// 宮棚 (put on, taken off or resized) with its mattress: the room x/z that keeps the main top board's centre (a bed's
// main part) in place, or null.
function partsGrowth(before, after) {
  const bed = model.isPartsBed(before) || model.isPartsBed(after);
  if (!model.hasParts(after) && !bed) return null;
  const centre = (f) => {
    if (bed) {
      const p = model.furnitureParts(f).find((x) => x.role === 'main');
      return p ? { x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 } : { x: 0, z: 0 };
    }
    const r = model.deskTop(f)?.rects?.[0];
    return r ? { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 } : { x: 0, z: 0 }; // a legacy grid: the whole top
  };
  const a = centre(before), b = centre(after);
  const sx = after.width !== before.width ? a.x - b.x : 0;
  const sz = after.depth !== before.depth ? a.z - b.z : 0;
  if (!sx && !sz) return null;
  const p = model.localToRoom(before, sx, sz);
  return { x: round1(p.x), z: round1(p.z) };
}

// ------------------------------------------------------------------- files: CSV, backup, restore

const BACKUP_FILE_MAX = 1.5 * 1024 * 1024 * 1024; // a chosen file larger than this is not read at all
const PHOTO_READS = 4;                             // photos read at once for a backup
// downloads.save codes after which nothing can be saved on this page (the save buttons go away), and the ones that
// refuse the file type: both mean "not here" to the person. SAVE_AGAIN: the ones a later save may get past. Any
// other code is one downloads.d.ts does not list, which it says to take as unavailable.
const SAVE_GONE = new Set(['unavailable', 'not_granted', 'capability_disabled', 'capability_removed']);
const SAVE_REFUSED = new Set(['extension_not_enabled', 'rejected_extension']);
const SAVE_AGAIN = new Set(['bad_request', 'transform_error', 'request_unknown', 'not_signed']);
const READ_ERRORS = { not_backup: 'notBackup', too_new: 'backupTooNew', too_large: 'backupTooLarge', unreadable: 'fileUnreadable' };
// A backup photo the store will never take (no image it can use, empty, too big): the thing comes back without it
// rather than stopping every run of the restore at the same place.
const PHOTO_REFUSED = new Set(['unsupported_type', 'invalid_request', 'too_large']);
// The page may not add photos at all (the assets grant refused or withdrawn): the things come back without their
// photos, the way they do where there is no assets capability.
const UPLOADS_OFF = new Set(['not_granted', 'capability_disabled', 'capability_removed']);
// The photo store is full: the things come back without their photos all the same (no more tries this run), while
// photos stay allowed on the page; once there is room, the same file again brings the photos back.
const PHOTOS_FULL = new Set(['quota_or_state', 'quota_exceeded']);

const distinctIds = (list) => [...new Set(list.filter((v) => typeof v === 'string' && v))];
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

function requireLoaded() {
  if (!store || !state.ready) throw fail('not_ready', MSG.notReady);
}

// A failed import stays failed for its URL in this document, so a later try asks under a new one.
async function backupModule() {
  if (!backupLoading) {
    backupTries += 1;
    backupLoading = loadModule(backupTries === 1 ? './backup.js' : `./backup.js?try=${backupTries}`);
  }
  const mod = await backupLoading;
  if (!mod?.parseBackup) {
    backupLoading = null;
    throw fail('load_failed', MSG.generic);
  }
  return mod;
}

// A save pressed before claude.use('downloads') has answered waits for the answer; with none, it is refused like
// one pressed later (and the save buttons give way to the note).
async function requireDownloads() {
  if (state.canDownload === null) await downloadsAnswer;
  if (!downloads) throw fail('unavailable', MSG.saveUnavailable);
}

// One file to the viewer through the downloads capability → 'saved', or 'declined' when they closed the prompt.
async function saveFile(filename, data) {
  if (!downloads) throw fail('unavailable', MSG.saveUnavailable);
  try {
    await downloads.save({ filename, data });
    return 'saved';
  } catch (err) {
    const code = typeof err?.code === 'string' ? err.code : '';
    if (code === 'declined') return 'declined';
    if (code === 'rate_limited') throw fail(code, MSG.savePromptOpen);
    if (code === 'too_large') throw fail(code, MSG.saveTooLarge);
    console.warn('[main] the file was not saved', err);
    if (!code || SAVE_AGAIN.has(code)) throw fail(code || 'save_failed', MSG.saveFailed);
    if (!SAVE_REFUSED.has(code)) {
      downloads = null;
      state.canDownload = false;
      refresh();
    }
    throw fail(code, MSG.saveUnavailable);
  }
}

// The photos of a backup that can still be read (Map id → Blob, in the order of `ids`), PHOTO_READS at a time;
// onProgress({ done, total }) first and after each one. Those the store knows are gone are not asked for.
async function readPhotos(ids, onProgress) {
  const total = ids.length;
  let done = 0;
  const progress = () => safely('onProgress', () => onProgress?.({ done, total }));
  progress();
  const found = new Map();
  if (!total) return found;
  const stored = await store.existingPhotoIds(ids).catch(() => null);
  const queue = stored ? ids.filter((id) => stored.has(id)) : [...ids];
  if (queue.length < total) {
    done = total - queue.length;
    progress();
  }
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      const blob = await store.readPhoto(id).catch((err) => {
        console.warn('[main] a photo could not be read for the backup', id, err);
        return null;
      });
      if (blob?.size) found.set(id, blob);
      done += 1;
      progress();
    }
  };
  await Promise.all(Array.from({ length: Math.min(PHOTO_READS, queue.length) }, worker));
  return new Map(ids.filter((id) => found.has(id)).map((id) => [id, found.get(id)]));
}

// Whether the photo stored as `id` has exactly these bytes (the copy an earlier run of the same restore uploaded).
async function sameBytes(id, blob) {
  const other = await store.readPhoto(id).catch(() => null);
  if (!other || other.size !== blob.size) return false;
  const [a, b] = (await Promise.all([other.arrayBuffer(), blob.arrayBuffer()])).map((buf) => new Uint8Array(buf));
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

// What goes up for a backup photo (Map backup photo id → Promise of the Blob): the store's own copy of it when it has
// one to make (a photo it does not take as it is goes up re-encoded), else the photo of the ZIP itself; made once.
function uploadCopies(photos) {
  const made = new Map();
  return (id) => {
    if (!made.has(id)) {
      const blob = photos.get(id);
      made.set(id, typeof store.restoreCopy === 'function' ? store.restoreCopy(blob) : Promise.resolve(blob));
    }
    return made.get(id);
  };
}

// The photo each thing of a backup comes back with: its own id while that one is still stored; else, when the ZIP has
// it and photos can be added, the copy an earlier run of this restore made (the thing's photo now, the very bytes
// that went up) or an upload from the ZIP (`uploads`, made just before the thing is written); the id as it is when
// nobody can tell which photos are stored; none otherwise. `lost`: the backup photos that do not come back.
async function photoPlan(manifest, photos, current, copyOf) {
  const now = new Map(current.map((i) => [i.id, i]));
  const items = Object.entries(manifest.items ?? {}).map(([id, record]) => [id, model.normalizeRecord('items', record).photo]);
  const stored = await store.existingPhotoIds(distinctIds([...items.map(([, p]) => p), ...items.map(([id]) => now.get(id)?.photo)]))
    .catch(() => null);
  const canUpload = !!store.canUpload;
  const ids = new Map();
  const uploads = new Map(); // item id → the backup's photo id to upload for it
  const lost = new Set();
  for (const [id, photo] of items) {
    if (!photo) {
      ids.set(id, null);
    } else if (stored?.has(photo)) {
      ids.set(id, photo);
    } else if (photos.has(photo) && canUpload) {
      const mine = now.get(id)?.photo;
      if (mine && mine !== photo && (!stored || stored.has(mine))) {
        const copy = await copyOf(photo).catch((err) => (PHOTO_REFUSED.has(err?.code) ? null : photos.get(photo)));
        if (copy && await sameBytes(mine, copy)) {
          ids.set(id, mine);
          continue;
        }
      }
      ids.set(id, photo);
      uploads.set(id, photo);
    } else {
      ids.set(id, stored ? null : photo);
      if (stored) lost.add(photo);
    }
  }
  return { ids, uploads, lost };
}

function stopped(err, done, total) {
  console.warn('[main] the restore stopped', err);
  const code = err?.code || 'unknown';
  return fail(code, MSG.restoreStopped(total, done, code), { done, total });
}

// restoreBackup's run: the steps of planRestore one after another (each write awaited, then a pause so the progress
// paints), the photos uploaded on the way; never deletes a document or an asset it did not just make.
async function runRestore(summary, onProgress) {
  const lib = await backupModule();
  const manifest = summary?.manifest;
  if (!manifest || typeof manifest !== 'object') throw fail('not_backup', MSG.notBackup);
  const photos = summary.photos instanceof Map ? summary.photos : new Map();
  const snap = store.getSnapshot();
  const copyOf = uploadCopies(photos);
  const { ids, uploads, lost } = await photoPlan(manifest, photos, snap.items, copyOf);
  const items = Object.fromEntries(Object.entries(manifest.items ?? {}).map(([id, r]) => [id, { ...r, photo: ids.get(id) ?? null }]));
  const plan = lib.planRestore({ ...manifest, items }, snap);
  // A thing whose photo is uploaded is written even when it looks the same (it points at a photo that is gone).
  const planned = new Set(plan.steps.filter((s) => s.collection === 'items').map((s) => s.id));
  const forced = [...uploads.keys()].filter((id) => !planned.has(id));
  let steps = plan.steps;
  if (forced.length) {
    const extra = lib.planRestore({ items: Object.fromEntries(forced.map((id) => [id, items[id]])) }, {}).steps;
    const byId = new Map([...plan.steps.filter((s) => s.collection === 'items'), ...extra].map((s) => [s.id, s]));
    steps = [...plan.steps.filter((s) => s.collection !== 'items'), ...Object.keys(items).filter((id) => byId.has(id)).map((id) => byId.get(id))];
  }
  const { total } = plan;
  let unchanged = plan.unchanged - forced.length;
  let written = 0;
  let photosUploaded = 0;
  const progress = () => safely('onProgress', () => onProgress?.({ done: unchanged + written, total }));
  progress();
  const uploaded = new Map(); // backup photo id → the id its one upload got (null: refused)
  let uploadsOff = false;      // photos cannot be added on this page, or the photo store is full: no more tries
  for (const step of steps) {
    let { body } = step;
    let fresh = null;
    const from = step.collection === 'items' ? uploads.get(step.id) : undefined;
    if (from) {
      if (!uploaded.has(from) && uploadsOff) uploaded.set(from, null);
      if (!uploaded.has(from)) {
        try {
          fresh = (await store.restorePhoto(await copyOf(from), { id: from })).id;
          photosUploaded += 1;
          uploaded.set(from, fresh);
        } catch (err) {
          if (UPLOADS_OFF.has(err?.code) || PHOTOS_FULL.has(err?.code)) uploadsOff = true;
          else if (!PHOTO_REFUSED.has(err?.code)) throw stopped(err, unchanged + written, total);
          console.warn('[main] a photo of the backup could not be put back', from, err);
          uploaded.set(from, null);
        }
      }
      if (uploaded.get(from) === null) lost.add(from);
      body = { ...body, photo: uploaded.get(from) };
      // Its photo refused again: nothing to write when the thing already is that way.
      if (body.photo === null && lib.planRestore({ items: { [step.id]: body } }, store.getSnapshot()).unchanged === 1) {
        unchanged += 1;
        progress();
        continue;
      }
    }
    try {
      await store.putRecord(step.collection, step.id, body);
    } catch (err) {
      if (fresh) {
        // Nothing points at it: the run is over, and the next one uploads again.
        photosUploaded -= 1;
        await store.deletePhoto(fresh).catch((e) => console.warn('[main] the photo uploaded for it was not deleted', e));
      }
      throw stopped(err, unchanged + written, total);
    }
    written += 1;
    progress();
    await nextTask();
  }
  refresh();
  return { total, done: unchanged + written, written, unchanged, photosUploaded, photosNotRestored: lost.size };
}

// ---------------------------------------------------------------------------------------- actions

const actions = {
  selectFurniture(id) {
    if (!id) return goOverview();
    if (!findFurniture(id) && !isPending(id)) return;
    // a piece the person picked (a tap in 3D, a list row, the switcher), not one an add or a back lands on: the phone's
    // sheet comes down from full for it (ui.js autoSnap, design 2026-11-15 §1)
    if (id !== state.selection.furnitureId) state.picked = { id, n: (state.picked?.n ?? 0) + 1 };
    select({ furnitureId: id }, focusIntent());
  },

  selectCell(furnitureId, cellId) {
    if (!furnitureId) return goOverview();
    const f = findFurniture(furnitureId);
    if (!f && !isPending(furnitureId)) return;
    let cid = cellId ?? null;
    if (cid && f) {
      const cell = model.findCell(f, cid);
      if (!cell || cell.kind === 'void') cid = null;
    }
    select({ furnitureId, cellId: cid }, focusIntent());
  },

  selectItem(itemId) {
    if (!itemId) {
      if (state.selection.itemId) select({ ...state.selection, itemId: null });
      return;
    }
    const item = findItem(itemId);
    if (item) showItem(item, false);
    else if (isPending(itemId)) select({ ...state.selection, itemId });
  },

  back() {
    const s = state.selection;
    if (s.itemId) return select({ ...s, itemId: null });
    if (s.cellId) return select({ ...s, cellId: null }, focusIntent());
    // From a box in a cell of another piece: to that cell, in view mode. The editor selects no cell, so there back goes
    // from a box to the piece it rests on or in.
    const f = findFurniture(s.furnitureId);
    const home = state.mode === 'view' ? model.cellOf(f, state.furniture) : null;
    if (home) return select({ furnitureId: f.restsOn, cellId: home.id }, focusIntent());
    const support = state.mode === 'edit' ? model.supportOf(f, state.furniture) : null;
    if (support) return select({ furnitureId: support.id, cellId: null });
    if (s.furnitureId) return goOverview();
    return undefined;
  },

  setQuery(text) {
    const q = String(text ?? '');
    if (q === state.query) return;
    state.query = q;
    refresh();
  },

  clearQuery() {
    actions.setQuery('');
  },

  revealItem(itemId) {
    const item = findItem(itemId);
    if (!item) return;
    if (state.mode !== 'view') {
      state.mode = 'view';
      state.cameraPreset = 'perspective';
    }
    showItem(item, true);
  },

  setMode(mode) {
    if ((mode !== 'view' && mode !== 'edit') || mode === state.mode) return;
    if (mode === 'edit' && (!state.canWrite || state.revoked)) {
      notify(MSG.readOnlyEdit, 'error');
      return;
    }
    state.mode = mode;
    if (mode !== 'edit') state.openingPick = null;
    if (mode === 'edit') {
      state.query = '';
      state.selection = { furnitureId: state.selection.furnitureId, cellId: null, itemId: null };
      cameraIntent = 'overview';
    } else {
      state.cameraPreset = 'perspective';
      cameraIntent = state.selection.furnitureId ? 'focus' : 'overview';
    }
    refresh();
  },

  switchRoom(roomId) {
    if (!findRoom(roomId) && !isPending(roomId)) return;
    setRoom(roomId);
  },

  async saveItem({ id = null, name, note = '', furnitureId = null, cellId = null, photoFile = null, removePhoto = false } = {}) {
    requireWritable();
    const errors = model.validateItem({ name, note });
    if (errors.length) throw invalid(errors);
    const existing = id ? findItem(id) : null;
    if (id && !existing) throw fail('not_found', MSG.itemMissing);
    const place = resolvePlace(furnitureId, cellId, existing);
    const fields = {
      name: String(name).trim(),
      note: String(note ?? '').trim(),
      roomId: place.roomId ?? existing?.roomId ?? state.roomId,
      furnitureId: place.furnitureId,
      cellId: place.cellId,
    };
    const uploaded = photoFile ? await store.uploadPhoto(photoFile) : null;
    let savedId = id;
    try {
      if (existing) {
        const patch = { ...fields };
        if (uploaded) patch.photo = uploaded.id;
        else if (removePhoto) patch.photo = null;
        const edited = fields.name !== existing.name || fields.note !== (existing.note ?? '') || uploaded || removePhoto;
        if (existing.sample && edited) patch.sample = false; // now the owner's own record
        await store.updateItem(id, patch);
      } else {
        savedId = await store.addItem({ ...fields, photo: uploaded ? uploaded.id : null });
        expectId(savedId);
      }
    } catch (err) {
      // Nothing points at the new upload yet, so removing it is safe.
      if (uploaded) store.deletePhoto(uploaded.id).catch((e) => console.warn('[main] unused photo was not deleted', e));
      throw err;
    }
    // Only after the item no longer points at it: the old photo of a replaced/removed picture.
    if (existing?.photo && (uploaded || removePhoto) && existing.photo !== uploaded?.id) {
      await store.deletePhoto(existing.photo).catch((err) => console.warn('[main] old photo was not deleted', err));
    }
    refresh();
    return savedId;
  },

  async moveItem(itemId, furnitureId, cellId) {
    requireWritable();
    const item = findItem(itemId);
    if (!item) throw fail('not_found', MSG.itemMissing);
    const place = resolvePlace(furnitureId, cellId, null);
    if (!place.furnitureId) throw fail('invalid', MSG.placeMissing);
    await store.updateItem(itemId, { furnitureId: place.furnitureId, cellId: place.cellId, roomId: place.roomId });
    if (state.selection.itemId === itemId) {
      if (place.roomId && place.roomId !== state.roomId) setRoom(place.roomId);
      select({ furnitureId: place.furnitureId, cellId: place.cellId, itemId }, focusIntent());
    }
  },

  async deleteItem(itemId) {
    requireWritable();
    const item = findItem(itemId);
    await store.deleteItem(itemId);
    if (state.selection.itemId === itemId) select({ ...state.selection, itemId: null });
    if (item) await deletePhotos([item]);
    refresh();
  },

  // 使用中 / 貸し出し中 / しまってある (status null). `since`: 貸した日 (the chosen day at 12:00); 使用中 is marked now.
  async setItemStatus(itemId, { status = null, lentTo = '', since = null } = {}) {
    requireWritable();
    const item = findItem(itemId);
    if (!item) throw fail('not_found', MSG.itemMissing);
    const errors = model.validateStatus({ status, lentTo, since });
    if (errors.length) throw invalid(errors);
    const patch = {
      status: status ?? null,
      lentTo: status === 'lent' ? String(lentTo ?? '').trim() : '',
      statusSince: status ? (Number.isFinite(since) && since > 0 ? since : Date.now()) : 0,
    };
    if (item.sample && status) patch.sample = false; // now the owner's own record
    await store.updateItem(itemId, patch);
    refresh();
  },

  async addRoom(data = {}) {
    requireWritable();
    const extra = cleanPatch(data);
    delete extra.outline; // saved only through setRoomShape
    delete extra.openings; // saved only through addOpening and the like
    const order = state.rooms.reduce((m, r) => Math.max(m, Number.isFinite(r.order) ? r.order : 0), -1) + 1;
    const room = model.defaultRoom({ order, ...extra });
    if (typeof room.name === 'string') room.name = room.name.trim();
    if (!extra.name) room.name = model.uniqueName(room.name, state.rooms.map((r) => r.name));
    const errors = model.validateRoom(room);
    if (errors.length) throw invalid(errors);
    const id = await store.addRoom(room);
    expectId(id);
    await whenShown('rooms', id);
    setRoom(id);
    return id;
  },

  async updateRoom(id, patch = {}) {
    requireWritable();
    const room = draftRoom(id);
    if (!room) throw fail('not_found', MSG.roomMissing);
    const clean = cleanPatch(patch);
    delete clean.outline; // saved only through setRoomShape
    delete clean.slopes; // saved only through setRoomSlopes
    delete clean.cornerHeights; // …setRoomCornerHeight
    delete clean.drops; // …and setRoomDrops
    if (typeof clean.name === 'string') clean.name = clean.name.trim();
    // A room with an outline takes its width and depth from it: they change with its shape (形を直す), nothing else.
    if (model.isShaped(room) && ['width', 'depth'].some((k) => k in clean && !deepEqual(clean[k], room[k]))) {
      throw invalid([MSG.sizeInShape]);
    }
    delete clean.openings; // saved only through addOpening, updateOpening, removeOpening and with a new size or shape
    // 下がり天井 follow a new width and depth as they follow a new shape: cut to the new walls, those left outside gone
    if (!model.isShaped(room) && Array.isArray(room.drops) && ['width', 'depth'].some((k) => k in clean && !deepEqual(clean[k], room[k]))) {
      const w = 'width' in clean ? clean.width : room.width, d = 'depth' in clean ? clean.depth : room.depth;
      if ([w, d].every((v) => Number.isFinite(+v) && +v > 0)) {
        const drops = model.dropsAfterReshape(room, model.rectOutline(+w, +d));
        if (!deepEqual(model.normalizeDrops(room.drops) ?? [], drops)) clean.drops = drops;
      }
    }
    const next = { ...room, ...clean };
    const errors = model.validateRoom(next);
    if (errors.length) throw invalid(errors);
    // The doors and windows of a room without an outline follow its width and depth (design 2026-11-12 §3): each
    // stays where it is in the room while its wall's line is still there, else at its distance on its wall; a size
    // one of them would not fit is refused. They are written with the size.
    if (!model.isShaped(room) && ['width', 'depth'].some((k) => k in clean && !deepEqual(clean[k], room[k]))) {
      const moved = model.reshapeOpenings(room, model.rectOutline(next.width, next.depth));
      if (moved.removed.length) throw invalid([MSG.openingsTooSmall]);
      if (moved.changed) clean.openings = moved.openings;
    }
    // A lower ceiling: what rests on a piece's top and would hit it goes down to the floor before the room is saved, so
    // it never shows through the new ceiling (when that fails, neither is saved). The height entered again puts down
    // what an earlier failed write, or another page, left up there. What stands in a cell stays: it is in the piece.
    const tooHigh = 'height' in clean ? state.furniture.filter((f) => {
      const s = f.roomId === id && !model.cellOf(f, state.furniture) ? model.supportOf(f, state.furniture) : null;
      return s && s.height + f.height > next.height + 1e-6;
    }) : [];
    // A piece hanging on a wall (resting on nothing above the floor) that would stick out comes down to fit.
    const floating = 'height' in clean ? state.furniture.filter((f) => f.roomId === id && f.y > 0
      && !model.supportOf(f, state.furniture) && f.y + f.height > next.height + 1e-6) : [];
    const changed = !Object.keys(clean).every((k) => deepEqual(room[k], clean[k]));
    if (!changed && !tooHigh.length && !floating.length) return;
    // Never shrink a room below a piece in it (a typo would push everything through the walls).
    const min = model.minRoomSize(state.furniture.filter((x) => x.roomId === id));
    if ((next.width < min.width && next.width < room.width) || (next.depth < min.depth && next.depth < room.depth)) {
      throw invalid([MSG.roomTooSmall]);
    }
    const lowered = new Map(floating.map((f) => [f.id, model.clampY(f, next, f.y)]));
    const around = state.furniture.filter((x) => x.roomId === id)
      .map((x) => (lowered.has(x.id) ? { ...x, y: lowered.get(x.id) } : x));
    await Promise.all([
      ...floating.map((f) => writeChanges(f.id, { y: lowered.get(f.id) })),
      ...lowerToFloor(tooHigh, next, around),
    ]);
    if (changed) await writeRoom(id, room, clean);
    const notice = tooHigh.length && floating.length ? MSG.ceilingBoth(quoted(tooHigh), floating)
      : tooHigh.length ? MSG.ceilingToFloor(quoted(tooHigh)) : floating.length ? MSG.ceilingLowered(floating) : '';
    if (notice) notify(notice, 'info');
    if ('width' in clean || 'depth' in clean) {
      // Keep every piece inside a room that got smaller; what rests on a piece moves with it.
      const moves = [];
      for (const f of state.furniture.filter((x) => x.roomId === id && !model.supportOf(x, state.furniture))) {
        const p = model.clampToRoom(f, next, f.x, f.z);
        if (p.x !== f.x || p.z !== f.z) moves.push(writeFurniture(f.id, p), ...carryWrites(f, p));
      }
      await Promise.all(moves);
    }
  },

  // 形を直す: the room takes a new outline (corners clockwise, js/roomshape.js) and its width and depth from it. One
  // that is no shape, or that a piece fitting the room now would not fit, is refused. Every piece resting on nothing
  // (on the floor, on a wall, lifted by y) that it leaves outside goes to the nearest spot inside, at its height, and
  // what rests on or in it goes along. The outline the room has already (a room without one: its rectangle) writes no
  // room, so a room without one keeps none; it still puts back inside what a failed write or an older page left outside.
  async setRoomShape(roomId, outline) {
    requireWritable();
    const room = draftRoom(roomId);
    if (!room) throw fail('not_found', MSG.roomMissing);
    const corners = Array.isArray(outline)
      ? outline.map((c) => ({ id: String(c?.id ?? ''), x: round6(c?.x), z: round6(c?.z) }))
      : outline;
    const problem = model.outlineProblem(corners);
    if (problem) throw invalid([problem]);
    const { room: next, moves, stuck } = model.reshapeRoom(room, corners, state.furniture);
    if (stuck) throw invalid([MSG.shapeTooSmall(model.furnitureName(stuck))]);
    const same = model.isShaped(room) ? deepEqual(room.outline, corners) : model.sameShape(corners, model.roomOutline(room));
    // The doors and windows go along (design 2026-11-12 §3), in the same write: kept where their wall's line still
    // is, else at their distance on the wall of their id; one that fits nowhere is left out (the editor asks first).
    // Sloped ceilings go along (design 2026-11-11 §2): kept on walls still there, taken by a wall split from a sloped
    // one, dropped with a wall that is gone or whose line now runs through the room.
    const moved = same ? null : model.reshapeOpenings(room, corners);
    if (!same) {
      const write = { outline: corners, width: next.width, depth: next.depth, ...(moved.changed ? { openings: moved.openings } : {}) };
      if (Array.isArray(next.slopes) && !deepEqual(model.normalizeSlopes(room.slopes, model.roomOutline(room)) ?? [], next.slopes)) {
        write.slopes = next.slopes;
      }
      if (Array.isArray(next.drops) && !deepEqual(model.normalizeDrops(room.drops) ?? [], next.drops)) write.drops = next.drops;
      if (Array.isArray(next.cornerHeights)
        && !deepEqual(model.normalizeCornerHeights(room.cornerHeights, model.roomOutline(room)) ?? [], next.cornerHeights)) {
        write.cornerHeights = next.cornerHeights;
      }
      await writeRoom(roomId, room, write);
    }
    // The pieces as they are once the room is written: one moved meanwhile (on this page or another) is not put back.
    const moving = same ? moves : model.reshapeRoom(room, corners, state.furniture).moves;
    await Promise.all(moving.filter(({ f, x, z }) => x !== f.x || z !== f.z)
      .flatMap(({ f, x, z }) => [writeFurniture(f.id, { x, z }), ...carryWrites(f, { x, z })]));
  },

  // ドア・窓 (design 2026-11-12): a room's doors and windows are one list on the room; every edit writes what the
  // data keeps of it (model.storedOpenings: the ones that stand, and the ones only the ceiling hides) with the
  // change. The edits of one room take turns (roomTurn), each from the list the one before wrote. addOpening gives
  // the new one's id.
  async addOpening(roomId, wallId, kind) {
    requireWritable();
    const room = draftRoom(roomId);
    if (!room) throw fail('not_found', MSG.roomMissing);
    const res = model.fitOpening(room, wallId, kind);
    if (res.error) throw invalid([res.error]);
    const openings = model.storedOpenings({ ...room, openings: [...model.storedOpenings(room), res.opening] });
    await writeRoom(roomId, room, { openings });
    return res.opening.id;
  },

  // patch: kind (another of its group: design 2026-11-15 §2), offset, width, height, sill, swing, hinge, open (a door
  // stays on the floor; swing and hinge go to the kinds that have them, open to a window).
  async updateOpening(roomId, id, patch = {}) {
    requireWritable();
    const room = draftRoom(roomId);
    if (!room) throw fail('not_found', MSG.roomMissing);
    const list = model.storedOpenings(room);
    const i = list.findIndex((o) => o.id === id);
    if (i < 0) throw fail('not_found', MSG.openingMissing);
    const cur = list[i];
    let next = { ...cur };
    if ('kind' in patch && patch.kind !== cur.kind) {
      next = model.retypedOpening(cur, patch.kind);
      if (!next) throw invalid([model.OPENING_MSG.data]);
    }
    for (const k of ['offset', 'width', 'height']) if (k in patch) next[k] = round6(patch[k]);
    if ('sill' in patch && model.OPENING_KINDS[next.kind].group !== 'door') next.sill = round6(patch.sill);
    if ('swing' in patch && model.SWING_KINDS.includes(next.kind)) next.swing = patch.swing;
    if ('hinge' in patch && model.SIDE_KINDS.includes(next.kind)) next.hinge = patch.hinge;
    if ('open' in patch && model.windowOpen(next)) next.open = patch.open;
    if (deepEqual(next, cur)) return;
    const problem = model.openingProblem(room, next);
    if (problem) throw invalid([problem]);
    const openings = model.storedOpenings({ ...room, openings: list.map((o, k) => (k === i ? next : o)) });
    await writeRoom(roomId, room, { openings });
  },

  async removeOpening(roomId, id) {
    requireWritable();
    const room = draftRoom(roomId);
    if (!room) throw fail('not_found', MSG.roomMissing);
    const list = model.storedOpenings(room);
    if (!list.some((o) => o.id === id)) throw fail('not_found', MSG.openingMissing);
    await writeRoom(roomId, room, { openings: list.filter((o) => o.id !== id) });
  },

  // 天井を斜めに (design 2026-11-11 §2–§3): the room's sloped ceilings, all at once ([] or null: a flat ceiling), each
  // { wall, low, run } on a wall of its outline. One a wall cannot carry, out of range, or a second on a wall is refused;
  // the slopes it has already write nothing. Saved in the outline's order. The pieces then above the ceiling over them
  // are told (they stay where they are: a slope moves nothing).
  async setRoomSlopes(roomId, slopes) {
    requireWritable();
    const room = draftRoom(roomId);
    if (!room) throw fail('not_found', MSG.roomMissing);
    if (slopes != null && !Array.isArray(slopes)) throw invalid([MSG.generic]);
    const num = (v) => (typeof v === 'string' ? (v.trim() === '' ? NaN : Number(v)) : v);
    const list = (slopes ?? []).map((v) => ({ wall: String(v?.wall ?? ''), low: round6(num(v?.low)), run: round6(num(v?.run)) }));
    const walls = new Set();
    for (const v of list) {
      if (walls.has(v.wall)) throw invalid([MSG.slopeTwice]);
      walls.add(v.wall);
      const problem = model.slopeProblem(room, v);
      if (problem) throw invalid([problem]);
    }
    const outline = model.roomOutline(room);
    const next = model.normalizeSlopes(list, outline) ?? [];
    if (deepEqual(model.normalizeSlopes(room.slopes, outline) ?? [], next)) return;
    await writeRoom(roomId, room, { slopes: next });
    const hits = model.ceilingHits({ ...room, slopes: next }, state.furniture);
    if (hits.length) notify(MSG.ceilingHit(hits), 'info');
  },

  // 角の高さ (design 2026-11-20): corner `cornerId` of the room lowered to `height` cm, or as high as the ceiling (null,
  // or the room's height or more); the other corners' stay. The pieces then above the ceiling are told.
  async setRoomCornerHeight(roomId, cornerId, height) {
    requireWritable();
    const room = draftRoom(roomId);
    if (!room) throw fail('not_found', MSG.roomMissing);
    const outline = model.roomOutline(room);
    const num = typeof height === 'string' ? (height.trim() === '' ? NaN : Number(height)) : height;
    const flat = cornerId == null || height == null || (Number.isFinite(num) && num >= Number(room.height));
    if (!flat) {
      const problem = model.cornerHeightProblem(room, String(cornerId), num);
      if (problem) throw invalid([problem]);
    }
    // no corner: every corner as high as the ceiling (天井を水平に)
    const others = cornerId == null ? [] : (model.normalizeCornerHeights(room.cornerHeights, outline) ?? []).filter((v) => v.corner !== cornerId);
    const next = model.normalizeCornerHeights(flat ? others : [...others, { corner: String(cornerId), height: round6(num) }], outline) ?? [];
    if (deepEqual(model.normalizeCornerHeights(room.cornerHeights, outline) ?? [], next)) return;
    await writeRoom(roomId, room, { cornerHeights: next });
    const hits = model.ceilingHits({ ...room, cornerHeights: next }, state.furniture);
    if (hits.length) notify(MSG.ceilingHit(hits), 'info');
  },

  // 下がり天井 (design 2026-11-18): the room's boxes hanging from the ceiling, all at once ([] or null: none), each
  // { id, x, z, width, depth, low }. One out of range or outside the room is refused; the boxes it has already write
  // nothing. The pieces then above the ceiling are told (they stay where they are).
  async setRoomDrops(roomId, drops) {
    requireWritable();
    const room = draftRoom(roomId);
    if (!room) throw fail('not_found', MSG.roomMissing);
    // a function gets the boxes as saved now (after the edits before it in the queue) and gives the new list, so two
    // quick edits never undo each other
    if (typeof drops === 'function') drops = drops((model.normalizeDrops(room.drops) ?? []).map((d) => ({ ...d })));
    if (drops != null && !Array.isArray(drops)) throw invalid([MSG.generic]);
    const num = (v) => (typeof v === 'string' ? (v.trim() === '' ? NaN : Number(v)) : v);
    const list = (drops ?? []).map((d) => ({ id: String(d?.id ?? ''), x: round6(num(d?.x)), z: round6(num(d?.z)),
      width: round6(num(d?.width)), depth: round6(num(d?.depth)), low: round6(num(d?.low)) }));
    if (list.length > model.DROP_LIMITS.max) throw invalid([`下がり天井は${model.DROP_LIMITS.max}個までです`]);
    const ids = new Set();
    const was = new Map((model.normalizeDrops(room.drops) ?? []).map((d) => [d.id, JSON.stringify(d)]));
    for (const d of list) {
      if (ids.has(d.id)) throw invalid([MSG.generic]);
      ids.add(d.id);
      // a new or changed box must lie wholly inside the room; one kept as it is may stick out (after a new shape)
      const problem = model.dropProblem(room, d, { strict: was.get(d.id) !== JSON.stringify(d) });
      if (problem) throw invalid([problem]);
    }
    const next = model.normalizeDrops(list) ?? [];
    if (deepEqual(model.normalizeDrops(room.drops) ?? [], next)) return;
    await writeRoom(roomId, room, { drops: next });
    const hits = model.ceilingHits({ ...room, drops: next }, state.furniture);
    if (hits.length) notify(MSG.dropHit(hits), 'info');
  },

  // One wall's sloped ceiling ({ low, run }), or none (null); the other walls' stay.
  async setRoomSlope(roomId, wallId, slope) {
    requireWritable();
    const room = findRoom(roomId);
    if (!room) throw fail('not_found', MSG.roomMissing);
    const others = (model.normalizeSlopes(room.slopes, model.roomOutline(room)) ?? []).filter((v) => v.wall !== wallId);
    return actions.setRoomSlopes(roomId, slope ? [...others, { ...slope, wall: wallId }] : others);
  },

  async deleteRoom(id) {
    requireWritable();
    const room = findRoom(id);
    if (!room) throw fail('not_found', MSG.roomMissing);
    if (state.rooms.length <= 1) throw fail('invalid', MSG.lastRoom);
    const furniture = state.furniture.filter((f) => f.roomId === id);
    const byId = new Map(state.furniture.map((f) => [f.id, f]));
    const items = state.items.filter((i) => model.effectiveRoomId(i, byId) === id);
    if (state.roomId === id) setRoom(model.sortRooms(state.rooms).find((r) => r.id !== id)?.id);
    await store.deleteItems(items.map((i) => i.id));
    for (const f of furniture) await store.deleteFurniture(f.id);
    await store.deleteRoom(id);
    await deletePhotos(items);
  },

  async addFurniture(type, { onto = null, cell = null } = {}) {
    requireWritable();
    const room = state.room;
    if (!room) throw fail('invalid', MSG.noRoom);
    const f = newPiece(type, room); // type: a preset key or { template: id }
    f.name = model.uniqueName(f.name, state.roomFurniture.map((x) => x.name));
    if (cell) {
      // Into the cell `cell` of `onto`, turned like it: at the front of the cell, or the free spot nearest that.
      const support = onto ? findFurniture(onto) : null;
      const home = support ? model.findCell(support, cell) : null;
      const probe = { ...f, rotation: support?.rotation ?? f.rotation };
      const problem = model.cellPlacementProblem(probe, support, home, state.furniture);
      if (problem) throw invalid([problem]);
      const spot = model.findSpotInCell(state.furniture, support, home, probe);
      if (!spot) throw invalid([MSG.noSpaceInCell(model.furnitureName(support), home.label)]);
      Object.assign(f, { restsOn: support.id, restsIn: home.id, rotation: probe.rotation }, spot);
    }
    // Onto the top of `onto`, or of the selected piece for presets that go on top (failing that, onto the floor).
    const target = onto ? findFurniture(onto)
      : model.placesOnTop(f.type) ? state.roomFurniture.find((x) => x.id === state.selection.furnitureId) : null;
    if (!cell && (onto || target)) {
      const probe = { ...f, rotation: target?.rotation ?? f.rotation };
      let problem = model.placementProblem(probe, target, room, state.furniture);
      const spot = problem ? null : model.findSpotOnTop(state.furniture, target, probe);
      if (!problem && !spot) problem = MSG.noSpaceOnTop(model.furnitureName(target));
      if (problem && onto) throw invalid([problem]);
      if (!problem) Object.assign(f, { restsOn: target.id, rotation: probe.rotation }, spot);
    }
    if (f.restsOn) Object.assign(f, landed(f));
    else {
      // A wall piece hangs at its preset's height (below the ceiling), from the middle of the back wall on.
      if (f.y > 0) f.y = model.clampY(f, room, f.y);
      Object.assign(f, model.findFreeSpot(state.roomFurniture, room, f));
    }
    const id = await store.addFurniture(f);
    expectId(id);
    select({ furnitureId: id }, focusIntent());
    return id;
  },

  async duplicateFurniture(id) {
    requireWritable();
    const src = findFurniture(id);
    if (!src) throw fail('not_found', MSG.furnitureMissing);
    const room = findRoom(src.roomId) ?? state.room;
    if (!room) throw fail('invalid', MSG.noRoom);
    const { id: _id, createdAt: _c, updatedAt: _u, sample: _s, ...rest } = src;
    const siblings = state.furniture.filter((f) => f.roomId === room.id);
    const copy = {
      ...JSON.parse(JSON.stringify(rest)),
      roomId: room.id,
      name: model.uniqueName(src.name, siblings.map((f) => f.name)),
      layout: model.cloneLayoutWithNewIds(src.layout),
      restsOn: null,
      restsIn: null,
    };
    // A copy of a resting piece goes onto the same top, or into the same cell, when there is room there; nothing on or
    // in the original is copied.
    const support = model.supportOf(src, state.furniture);
    const home = model.cellOf(src, state.furniture);
    let spot = null;
    if (home) {
      spot = model.cellPlacementProblem(copy, support, home, siblings) ? null
        : model.findSpotInCell(siblings, support, home, copy, { x: src.x, z: src.z });
    } else if (support && !model.placementProblem(copy, support, room, siblings)) {
      spot = model.findSpotOnTop(siblings, support, copy, { x: src.x, z: src.z });
    }
    if (spot) Object.assign(copy, { restsOn: support.id, restsIn: home?.id ?? null }, spot, landed(copy));
    else {
      // A copy of a piece resting on nothing keeps its height above the floor (beside the original, on its wall).
      if (copy.y > 0) copy.y = support ? 0 : model.clampY(copy, room, copy.y);
      Object.assign(copy, model.findFreeSpot(siblings, room, copy, { x: src.x, z: src.z }));
    }
    const newId = await store.addFurniture(copy);
    expectId(newId);
    select({ furnitureId: newId }, focusIntent());
    return newId;
  },

  // A size shown while it is stepped (width, depth, height; null drops it). Nothing is written.
  previewFurniture(id, patch = null) {
    const clean = {};
    for (const k of ['width', 'depth', 'height', 'x', 'z']) if (Number.isFinite(patch?.[k])) clean[k] = round1(patch[k]);
    const had = previews.has(id);
    if (!Object.keys(clean).length || !findFurniture(id)) {
      if (!had) return;
      previews.delete(id);
    } else {
      requireWritable();
      if (had && deepEqual(previews.get(id), clean)) return;
      previews.set(id, Object.freeze(clean));
    }
    overlayVersion += 1;
    refresh();
  },

  // Whether piece `id` may take `patch` (sizes, and x / z with them: design 2026-11-18 §1) as the editor's size fields
  // would let it: the first problem in words, or null. A piece on the floor also has to stay where it is put: one the
  // walls would push aside (it reaches them) is refused, so a handle stops at the wall.
  resizeProblem(id, patch = {}) {
    const f = findFurniture(id);
    if (!f) return MSG.furnitureMissing;
    const raw = storeData.furniture.find((x) => x.id === id) ?? f;
    const base = { ...raw, ...(overlay.get(id)?.patch ?? {}) };
    const next = { ...base, ...patch };
    const before = new Set(model.validateFurniture(base));
    const errors = model.validateFurniture(next).filter((e) => !before.has(e));
    if (errors.length) return errors[0];
    const room = findRoom(next.roomId);
    const support = model.supportOf(base, state.furniture);
    const home = model.cellOf(base, state.furniture);
    if (support) {
      const problem = home ? model.cellPlacementProblem(next, support, home, state.furniture)
        : model.placementProblem(next, support, room, state.furniture);
      if (problem) return problem;
      // and it stays where it is put: one the top's or the cell's edge or a piece beside it would push aside (as the
      // save would) is refused, so a handle stops there
      const moved = (g) => {
        const q = home ? spotInCell(g, support, home, g.x, g.z) : spotOnTop(g, support, g.x, g.z);
        return Math.abs(q.x - g.x) > 0.05 || Math.abs(q.z - g.z) > 0.05;
      };
      return moved(next) && !moved(base) ? MSG.pieceBlocked : null;
    }
    if (!room) return null;
    if (!model.fitsRoom(next, room) && model.fitsRoom(base, room)) return model.isShaped(room) ? MSG.pieceTooBigShape : MSG.pieceTooBig(room);
    const off = (g) => {
      const p = model.clampToRoom(g, room, g.x, g.z);
      return Math.abs(p.x - g.x) > 0.05 || Math.abs(p.z - g.z) > 0.05;
    };
    if (off(next) && !off(base)) return model.isShaped(room) ? MSG.pieceTooBigShape : MSG.pieceTooBig(room);
    const top = (Number(next.y) || 0) + next.height;
    if (Number.isFinite(room.height) && top > room.height + 1e-6 && top > (Number(base.y) || 0) + base.height) return MSG.pieceTooTall;
    return null;
  },

  // A door or window shown at `to` ({ offset?, sill? }) while it is moved, as far as it goes there (model.slidOpening),
  // or with one edge pulled (`to` { edge, at }: model.resizedOpening, design 2026-11-19 §3); null drops it.
  // → { offset, sill, width, height, stopped } as shown, or null. `only` with null: dropped only while it still shows there.
  previewOpening(roomId, id, to = null, only = null) {
    const had = openingPreviews.get(roomId);
    if (!to) {
      if (!had) return null;
      if (only && !(had.id === id && OPENING_KEYS.every((k) => only[k] == null || had.patch[k] === only[k]))) return null;
      openingPreviews.delete(roomId);
      refresh();
      return null;
    }
    requireWritable();
    const room = draftRoom(roomId);
    // from where it is shown (a long pull walks 1 cm at a time only over the new part of the way)
    const from = room && had?.id === id && Array.isArray(room.openings)
      ? { ...room, openings: room.openings.map((o) => (o.id === id ? { ...o, ...had.patch } : o)) } : room;
    const res = !from ? null : to.edge ? model.resizedOpening(from, id, to.edge, to.at) : model.slidOpening(from, id, to);
    if (!res) return null;
    const stored = model.storedOpenings(room).find((o) => o.id === id);
    const patch = Object.fromEntries(OPENING_KEYS.map((k) => [k, res.opening[k]]));
    if (stored && OPENING_KEYS.every((k) => stored[k] === patch[k])) {
      if (had) {
        openingPreviews.delete(roomId);
        refresh();
      }
    } else if (!(had && had.id === id && deepEqual(had.patch, patch))) {
      openingPreviews.set(roomId, { id, patch });
      refresh();
    }
    return { ...patch, stopped: res.stopped };
  },

  // The door or window picked in the shape view (or by a tap in the 3D view), marked in the 3D view and there for the
  // grab (design 2026-11-18 §2); null lets it go.
  markOpening(id = null) {
    const next = id || null;
    if (state.openingPick === next) return;
    state.openingPick = next;
    scheduleRender();
  },

  async updateFurniture(id, patch = {}) {
    requireWritable();
    const f = findFurniture(id);
    if (!f) throw fail('not_found', MSG.furnitureMissing);
    const clean = cleanPatch(patch);
    delete clean.restsOn; // where a piece rests (and in which cell) changes through moveFurniture / placeFurniture
    delete clean.restsIn;
    const support = model.supportOf(f, state.furniture);
    const home = model.cellOf(f, state.furniture);
    // `y` (cm from the floor to its bottom) belongs to a piece resting on nothing; on or in another piece it stands
    // where that holds it.
    if (support) delete clean.y;
    else if ('y' in clean && !Number.isFinite(clean.y)) throw invalid([MSG.yNumberOnly]);
    if ('rotation' in clean && Number.isFinite(clean.rotation)) clean.rotation = model.normalizeDeg(clean.rotation);
    if (clean.layout) clean.layout = model.normalizeLayout(clean.layout);
    if (typeof clean.name === 'string') clean.name = clean.name.trim();
    const next = { ...f, ...clean };
    const errors = model.validateFurniture(next);
    if (errors.length) throw invalid(errors);
    const room = findRoom(next.roomId);
    if (!support && ('y' in clean || ('height' in clean && f.y > 0))) {
      // Between the floor and the ceiling, also under a new height. A piece holding boxes stays down: raised, it
      // would hold nothing (they would be left standing in the air).
      const y = room ? model.clampY(next, room, 'y' in clean ? round1(clean.y) : f.y) : Math.max(0, round1(clean.y ?? f.y));
      if (y > 0 && !(f.y > 0) && model.childrenOf(f, state.furniture).length) {
        throw invalid([MSG.raiseHolding(model.furnitureName(f))]);
      }
      clean.y = y;
      next.y = y;
    }
    if (support) {
      // On a top or in a cell, a new size, turn or place has to suit it there; a name, a colour or a layout always
      // goes (even for a box a ceiling lowered elsewhere has left poking through).
      const placing = [...GEOMETRY_KEYS, 'height'].some((k) => k in clean && !deepEqual(f[k], clean[k]));
      const problem = !placing ? null
        : home ? model.cellPlacementProblem(next, support, home, state.furniture)
          : model.placementProblem(next, support, room, state.furniture);
      if (problem) throw invalid([problem]);
    } else if (room && !model.fitsRoom(next, room) && model.fitsRoom(f, room)) {
      throw invalid([model.isShaped(room) ? MSG.pieceTooBigShape : MSG.pieceTooBig(room)]);
    }
    if (clean.layout) clean.layout = replacingLayout(f.layout, clean.layout);
    // A desk or bed part change (model.applyDeskPart, applyBedPart: layout + width/depth) grows the piece on the
    // part's side.
    const grown = clean.layout && !['x', 'z', 'rotation'].some((k) => k in clean) ? partsGrowth(f, next) : null;
    if (grown) {
      Object.assign(next, grown);
      Object.assign(clean, grown);
    }
    if ((room || support) && GEOMETRY_KEYS.some((k) => k in clean)) {
      // On a top or in a cell it also stays clear of the pieces beside it, as when it is moved there.
      const p = home ? spotInCell(next, support, home, next.x, next.z)
        : support ? spotOnTop(next, support, next.x, next.z) : model.clampToRoom(next, room, next.x, next.z);
      if (p.x !== next.x) clean.x = p.x;
      if (p.z !== next.z) clean.z = p.z;
    }
    const changed = Object.fromEntries(Object.entries(clean).filter(([k, v]) => !deepEqual(f[k], v)));
    const own = Object.keys(changed).length ? writeFurniture(id, changed) : null;
    // What rests on it or stands in it follows a new size, place, turn or layout (the same value entered again puts
    // right what a failed write left behind); a name or a colour leaves it be. A bed's 宮棚 leaves the mattress where
    // it was, so the boxes under it stay too: carried from the grown pose, they go along only as far as the room
    // pushed the bed back. A desk part carries its boxes with the piece as before.
    const from = grown && (model.isPartsBed(f) || model.isPartsBed(next)) ? { ...f, ...grown } : f;
    const follow = ['x', 'z', 'width', 'depth', 'height', 'rotation', 'layout'].some((k) => k in clean)
      ? childrenFollow(f, { ...f, ...changed }, room, from) : { writes: [], notice: null };
    await Promise.all([own, ...follow.writes]);
    if (follow.notice) notify(follow.notice, 'info');
  },

  async moveFurniture(id, pos = {}) {
    requireWritable();
    const f = findFurniture(id);
    if (!f) throw fail('not_found', MSG.furnitureMissing);
    const room = findRoom(f.roomId);
    if (!room) throw fail('invalid', MSG.roomMissing);
    const x = Number.isFinite(+pos.x) ? round1(+pos.x) : f.x;
    const z = Number.isFinite(+pos.z) ? round1(+pos.z) : f.z;
    // `restsOn` given: the piece to go onto, or with `restsIn` into that cell of it (null = the floor); left out: the
    // place it is in now, its cell included.
    const target = 'restsOn' in pos ? pos.restsOn || null : model.surfaceOf(f, state.furniture);
    const cellId = 'restsOn' in pos ? (target && pos.restsIn) || null : model.cellOf(f, state.furniture)?.id ?? null;
    if (target && cellId) {
      const support = findFurniture(target);
      const cell = support ? model.findCell(support, cellId) : null;
      const problem = model.cellPlacementProblem(f, support, cell, state.furniture);
      if (problem) throw invalid([problem]);
      await writeChanges(id, { ...spotInCell(f, support, cell, x, z), restsOn: support.id, restsIn: cell.id, ...landed(f) });
      return;
    }
    if (target) {
      const support = findFurniture(target);
      const problem = model.placementProblem(f, support, room, state.furniture);
      if (problem) throw invalid([problem]);
      await writeChanges(id, { ...spotOnTop(f, support, x, z), restsOn: support.id, restsIn: null, ...landed(f) });
      return;
    }
    const p = model.clampToRoom(f, room, x, z);
    const down = f.restsOn || f.restsIn ? { ...p, restsOn: null, restsIn: null } : p;
    await Promise.all([writeChanges(id, down), ...carryWrites(f, p)]);
  },

  async rotateFurniture(id, deltaDeg) {
    requireWritable();
    const f = findFurniture(id);
    if (!f) throw fail('not_found', MSG.furnitureMissing);
    const rotation = model.normalizeDeg((Number(f.rotation) || 0) + (Number(deltaDeg) || 0));
    if (rotation === model.normalizeDeg(f.rotation)) return;
    const patch = { rotation };
    const support = model.supportOf(f, state.furniture);
    const home = model.cellOf(f, state.furniture);
    if (home) {
      // In a cell it turns about its centre and stays in that cell.
      const turned = { ...f, rotation };
      if (!model.fitsInCell(turned, support, home)) {
        throw invalid([MSG.turnTooBigCell(model.furnitureName(support), home.label)]);
      }
      await writeChanges(id, { ...patch, ...spotInCell(turned, support, home, f.x, f.z) });
      return;
    }
    if (support) {
      // On a top it turns about its centre and stays on that top.
      const turned = { ...f, rotation };
      if (!model.fitsOnTop(turned, support)) throw invalid([MSG.turnTooBigTop(model.furnitureName(support))]);
      await writeChanges(id, { ...patch, ...spotOnTop(turned, support, f.x, f.z) });
      return;
    }
    const room = findRoom(f.roomId);
    if (room) {
      if (!model.fitsRoom({ ...f, rotation }, room) && model.fitsRoom(f, room)) throw invalid([MSG.turnTooBig]);
      const p = model.rotateInRoom(f, room, rotation);
      if (p.x !== f.x) patch.x = p.x;
      if (p.z !== f.z) patch.z = p.z;
    }
    await Promise.all([writeFurniture(id, patch), ...carryWrites(f, { x: patch.x ?? f.x, z: patch.z ?? f.z, rotation })]);
  },

  // 向き as entered: whole degrees (a string read as a number), turned the way rotateFurniture turns a piece, in its
  // cell, on its top or in the room; a wall piece keeps its height.
  async rotateFurnitureTo(id, deg) {
    requireWritable();
    const f = findFurniture(id);
    if (!f) throw fail('not_found', MSG.furnitureMissing);
    const value = typeof deg === 'string' ? (deg.trim() === '' ? NaN : Number(deg)) : deg;
    if (!Number.isFinite(value)) throw invalid([MSG.angleNumberOnly]);
    const rotation = model.normalizeDeg(Math.round(value));
    if (rotation === model.normalizeDeg(f.rotation)) return;
    // As the turn that gets there: normalizeDeg's rounding to 1e-6 takes up the float error of the difference.
    await actions.rotateFurniture(id, rotation - (Number(f.rotation) || 0));
  },

  // 壁に沿わせる: a piece resting on nothing (on the floor, on a wall, lifted by y) turns to face the room from the wall
  // nearest to it and stands against it, at its height; what rests on or in it goes along. A piece on or in another one
  // stays as it is. One that would fit nowhere in the room at that wall's angle is refused, as a turn to it is: it would
  // stick out through the walls.
  async alignFurniture(id) {
    requireWritable();
    const f = findFurniture(id);
    if (!f) throw fail('not_found', MSG.furnitureMissing);
    const room = findRoom(f.roomId);
    if (!room) throw fail('invalid', MSG.roomMissing);
    if (model.supportOf(f, state.furniture)) return;
    const p = model.alignToWall(f, room);
    if (Math.abs(p.x - f.x) <= 1e-6 && Math.abs(p.z - f.z) <= 1e-6 && p.rotation === model.normalizeDeg(f.rotation)) return;
    if (!model.fitsRoom({ ...f, rotation: p.rotation }, room) && model.fitsRoom(f, room)) throw invalid([MSG.turnTooBig]);
    await Promise.all([writeFurniture(id, { x: p.x, z: p.z, rotation: p.rotation }), ...carryWrites(f, p)]);
  },

  // The 置き場所 select: into the cell `cellId` of `supportId` (turned like it, at the front of the cell or the free
  // spot nearest that), onto its top (turned like it, at the free spot nearest its centre) or, with null, onto the
  // floor near where it is.
  async placeFurniture(id, supportId = null, cellId = null) {
    requireWritable();
    const f = findFurniture(id);
    if (!f) throw fail('not_found', MSG.furnitureMissing);
    const room = findRoom(f.roomId);
    if (!room) throw fail('invalid', MSG.roomMissing);
    const target = supportId || null;
    const into = (target && cellId) || null;
    const here = model.cellOf(f, state.furniture)?.id ?? null;
    if (target === model.surfaceOf(f, state.furniture) && into === here) return;
    if (!target) {
      await Promise.all(lowerToFloor([f], room, state.furniture.filter((o) => o.roomId === f.roomId)));
      return;
    }
    const support = findFurniture(target);
    const probe = { ...f, rotation: support?.rotation ?? f.rotation };
    if (into) {
      const cell = support ? model.findCell(support, into) : null;
      const problem = model.cellPlacementProblem(probe, support, cell, state.furniture);
      if (problem) throw invalid([problem]);
      const spot = model.findSpotInCell(state.furniture, support, cell, probe);
      if (!spot) throw invalid([MSG.noSpaceInCell(model.furnitureName(support), cell.label)]);
      await writeChanges(id, { restsOn: support.id, restsIn: cell.id, rotation: probe.rotation, ...spot, ...landed(f) });
      return;
    }
    const problem = model.placementProblem(probe, support, room, state.furniture);
    if (problem) throw invalid([problem]);
    const spot = model.findSpotOnTop(state.furniture, support, probe, { x: support.x, z: support.z });
    if (!spot) throw invalid([MSG.noSpaceOnTop(model.furnitureName(support))]);
    await writeChanges(id, { restsOn: support.id, restsIn: null, rotation: probe.rotation, ...spot, ...landed(f) });
  },

  async deleteFurniture(id, { withItems = false, withChildren = false } = {}) {
    requireWritable();
    const f = findFurniture(id);
    const children = f ? model.childrenOf(f, state.furniture) : [];
    // What rests on it or stands in it is deleted first (withChildren) or put down on the floor before it goes.
    const ids = withChildren ? [...children.map((c) => c.id), id] : [id];
    if (children.length && !withChildren) {
      const without = state.furniture.filter((o) => o.roomId === f.roomId && o.id !== id);
      await Promise.all(lowerToFloor(children, findRoom(f.roomId), without));
    }
    const items = state.items.filter((i) => ids.includes(i.furnitureId));
    if (withItems) await store.deleteItems(items.map((i) => i.id));
    for (const fid of ids) {
      await store.deleteFurniture(fid);
      if (overlay.delete(fid)) overlayVersion += 1;
    }
    if (ids.includes(state.selection.furnitureId)) select(EMPTY_SELECTION, state.mode === 'view' ? 'overview' : null);
    if (withItems) await deletePhotos(items);
    refresh();
  },

  async removeSampleItems() {
    requireWritable();
    if (removingSamples) return removingSamples; // already running: one pass deletes them all
    const items = state.items.filter((i) => i.sample === true);
    if (!items.length) return 0;
    removingSamples = (async () => {
      await store.deleteItems(items.map((i) => i.id));
      await deletePhotos(items);
      refresh();
      return items.length;
    })();
    try {
      return await removingSamples;
    } finally {
      removingSamples = null;
    }
  },

  // マイ家具 (SPEC §13.4): the piece as it is now (size, colour, layout), under a name no other template has.
  // Resolves once the new template is in state.templates.
  async saveTemplate(furnitureId) {
    requireWritable();
    const f = findFurniture(furnitureId);
    if (!f) throw fail('not_found', MSG.furnitureMissing);
    const t = model.templateFromFurniture(f);
    t.name = fitName(model.furnitureName(f), state.templates.map((x) => x.name));
    const id = await store.addTemplate(t);
    await whenShown('templates', id);
    return { id, name: t.name };
  },

  async deleteTemplate(id) {
    requireWritable();
    await store.deleteTemplate(id); // already gone (another device) is fine
    refresh();
  },

  // A small picture of `data` (furniture data, e.g. model.createFurniture(key)) from the 3D view → Promise of a PNG
  // data URL, or null while the scene cannot draw one (not loaded, no WebGL). Never rejects.
  furnitureThumbnail(data, opts = {}) {
    if (typeof scene?.renderThumbnail !== 'function' || !data) return Promise.resolve(null);
    try {
      return Promise.resolve(scene.renderThumbnail(data, { theme: state.theme, ...opts }))
        .then((url) => (typeof url === 'string' && url ? url : null), (err) => {
          console.warn('[main] thumbnail failed', err);
          return null;
        });
    } catch (err) {
      console.warn('[main] thumbnail failed', err);
      return Promise.resolve(null);
    }
  },

  setInsets(value = {}) {
    const next = { top: px(value.top), right: px(value.right), bottom: px(value.bottom), left: px(value.left) };
    const key = `${next.top},${next.right},${next.bottom},${next.left}`;
    if (key === insetsKey) return;
    insets = next;
    insetsKey = key;
    if (scene) safely('scene.setViewportInsets', () => scene.setViewportInsets({ ...insets }));
  },

  setCameraPreset(preset) {
    if ((preset !== 'perspective' && preset !== 'top') || preset === state.cameraPreset) return;
    state.cameraPreset = preset;
    refresh();
  },

  photoUrl(photoId) {
    return photoId && store ? store.photoUrl(photoId) : '';
  },

  // 物の一覧: every thing of every room as one CSV file for the viewer → 'saved' | 'declined'.
  async exportItemsCsv() {
    requireLoaded();
    await requireDownloads();
    const lib = await backupModule();
    const now = Date.now();
    return saveFile(lib.csvFileName(now), lib.itemsCsv(store.getSnapshot(), { now }));
  },

  // Everything (all rooms, マイ家具, the photos that can still be read) as one ZIP for the viewer.
  // onProgress({ done, total }) while the photos are read → { status: 'saved' | 'declined', missingPhotos }.
  async saveBackup({ onProgress } = {}) {
    requireLoaded();
    await requireDownloads();
    const lib = await backupModule();
    const createdAt = Date.now();
    const snap = store.getSnapshot();
    const records = { rooms: snap.rooms, furniture: snap.furniture, items: snap.items, templates: snap.templates };
    const ids = distinctIds(records.items.map((i) => i.photo));
    const photos = await readPhotos(ids, onProgress);
    let zip;
    try {
      zip = await lib.createZip(lib.buildBackup(records, { createdAt, photos }).entries, { date: createdAt });
    } catch (err) {
      if (err?.code === 'too_large') throw fail('too_large', MSG.saveTooLarge);
      console.error('[main] the backup could not be made', err);
      throw fail('save_failed', MSG.saveFailed);
    }
    return { status: await saveFile(lib.backupFileName(createdAt), zip), missingPhotos: ids.length - photos.size };
  },

  // A chosen file → BackupSummary { createdAt, counts: { rooms, furniture, items, templates, photos }, manifest,
  // photos } for the confirm dialog and restoreBackup; a file that is none rejects with the message to show.
  async readBackup(file) {
    if (typeof file?.size === 'number' && file.size > BACKUP_FILE_MAX) throw fail('too_large', MSG.backupTooLarge);
    const lib = await backupModule();
    try {
      const { manifest, photos } = await lib.parseBackup(file);
      return { createdAt: manifest.createdAt, counts: { ...manifest.counts }, manifest, photos };
    } catch (err) {
      const key = READ_ERRORS[err?.code];
      if (!key) console.error('[main] the backup could not be read', err);
      throw fail(key ? err.code : 'unreadable', MSG[key ?? 'fileUnreadable']);
    }
  },

  // Puts back what a backup holds, one write at a time (rooms → furniture → マイ家具 → things): what is already equal
  // is skipped, what was added since stays, nothing is deleted. onProgress({ done, total }) after each write (done
  // starts at the unchanged ones) → { total, done, written, unchanged, photosUploaded }. A write that fails stops the
  // run: it rejects { code, message: MSG.restoreStopped(total, done, code), done, total }, and the same file again finishes.
  async restoreBackup(summary, { onProgress } = {}) {
    requireWritable();
    if (restoring) throw fail('busy', MSG.busy);
    restoring = true;
    try {
      return await runRestore(summary, onProgress);
    } finally {
      restoring = false;
    }
  },
};

// The actions that write a room's doors and windows, or move them, take turns per room (roomTurn above). Each is a
// step of the room's 戻す・やり直す (recorded below).
const ROOM_EDITS = ['updateRoom', 'setRoomShape', 'setRoomSlopes', 'setRoomCornerHeight', 'setRoomDrops', 'addOpening', 'updateOpening', 'removeOpening'];
for (const name of ROOM_EDITS) {
  const run = actions[name];
  actions[name] = (roomId, ...rest) => roomTurn(roomId, () => recorded(name, roomId, () => run(roomId, ...rest)));
}

// 戻す・やり直す (design 2026-11-20): per room, the last HISTORY_MAX room edits on this page, each as the fields of the
// room it changed (before and after) and the pieces it moved (a new shape or a lower ceiling moves them). A burst of the
// same edit (a drag's writes, − / + steps) is one step. 戻す writes the before side back, やり直す the after side; a
// piece moved since (by hand, on this page or another) is left where it is. A new edit drops what could be redone.
const HISTORY_MAX = 20;
const HISTORY_MERGE_MS = 700;
const HISTORY_SKIP = new Set(['id', 'createdAt', 'updatedAt']);
function historyOf(id) {
  let h = histories.get(id);
  if (!h) histories.set(id, (h = { undo: [], redo: [] }));
  return h;
}
const fieldsOf = (rec) => Object.fromEntries(Object.entries(rec ?? {}).filter(([k]) => !HISTORY_SKIP.has(k)));
// the fields that differ, each side's value (null where a side has none, which the store keeps as none)
function fieldDiff(a, b) {
  const before = {};
  const after = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (deepEqual(a[k], b[k])) continue;
    before[k] = a[k] === undefined ? null : a[k];
    after[k] = b[k] === undefined ? null : b[k];
  }
  return Object.keys(before).length ? { before, after } : null;
}
const piecesOf = (roomId) => new Map(state.furniture.filter((f) => f.roomId === roomId).map((f) => [f.id, fieldsOf(f)]));
async function recorded(name, roomId, run) {
  const room0 = fieldsOf(draftRoom(roomId));
  const pieces0 = piecesOf(roomId);
  const out = await run();
  const now = draftRoom(roomId);
  if (!now) return out;
  const room = fieldDiff(room0, fieldsOf(now));
  const pieces = {};
  for (const [id, after] of piecesOf(roomId)) {
    const d = pieces0.has(id) ? fieldDiff(pieces0.get(id), after) : null;
    if (d) pieces[id] = d;
  }
  if (!room && !Object.keys(pieces).length) return out;
  const h = historyOf(roomId);
  const t = Date.now();
  const last = h.undo.at(-1);
  // (天井を水平に and a ceiling template level the corners, then set the slopes: one step)
  const joins = last && (last.name === name || (last.name === 'setRoomCornerHeight' && name === 'setRoomSlopes'));
  if (joins && t - last.at < HISTORY_MERGE_MS && !h.redo.length) {
    // one step: the earliest before, the latest after
    if (room) last.room = { before: { ...room.before, ...(last.room?.before ?? {}) }, after: { ...(last.room?.after ?? {}), ...room.after } };
    for (const [id, d] of Object.entries(pieces)) {
      const was = last.pieces[id];
      last.pieces[id] = was ? { before: { ...d.before, ...was.before }, after: { ...was.after, ...d.after } } : d;
    }
    last.at = t;
  } else {
    h.undo.push({ name, at: t, room, pieces });
    if (h.undo.length > HISTORY_MAX) h.undo.shift();
  }
  h.redo.length = 0;
  refresh();
  return out;
}
// One step back (戻す) or forward (やり直す) in the room's history; false when there is none.
function stepHistory(roomId, back) {
  return roomTurn(roomId, async () => {
    requireWritable();
    const h = historyOf(roomId);
    const from = back ? h.undo : h.redo;
    const step = from.pop();
    if (!step) return false;
    const side = back ? 'before' : 'after';
    const other = back ? 'after' : 'before';
    let gone = false;
    try {
      const room = draftRoom(roomId);
      if (!room) {
        gone = true;
        h.undo.length = 0;
        h.redo.length = 0;
        throw fail('not_found', MSG.roomMissing);
      }
      if (step.room) {
        const next = { ...room, ...step.room[side] };
        for (const [k, v] of Object.entries(step.room[side])) if (v === null) delete next[k];
        const errors = model.validateRoom(next);
        if (errors.length) throw invalid(errors);
        await writeRoom(roomId, room, step.room[side]);
      }
      await Promise.all(Object.entries(step.pieces).flatMap(([id, d]) => {
        const f = findFurniture(id);
        // only a piece still where this step left it
        if (!f || f.roomId !== roomId || !Object.keys(d[other]).every((k) => deepEqual(f[k] ?? null, d[other][k]))) return [];
        return [writeFurniture(id, d[side])];
      }));
      // every piece resting on nothing kept inside the room as it is now (one put there since this step, or one this
      // step could not take back); what rests on or in it goes along
      const now = draftRoom(roomId);
      if (now && step.room) {
        const moves = [];
        for (const f of state.furniture.filter((x) => x.roomId === roomId && !model.supportOf(x, state.furniture))) {
          const p = model.clampToRoom(f, now, f.x, f.z);
          if (p.x !== f.x || p.z !== f.z) moves.push(writeFurniture(f.id, { x: p.x, z: p.z }), ...carryWrites(f, p));
        }
        await Promise.all(moves);
      }
    } catch (err) {
      if (!gone) from.push(step);
      refresh();
      throw err;
    }
    (back ? h.redo : h.undo).push(step);
    step.at = 0; // never merged with the edit after it
    if (step.room) {
      const hits = model.ceilingHits(draftRoom(roomId), state.furniture);
      if (hits.length) notify(MSG.ceilingHit(hits), 'info');
    }
    refresh();
    return true;
  });
}
actions.undoRoom = (roomId) => stepHistory(roomId, true);
actions.redoRoom = (roomId) => stepHistory(roomId, false);

// ------------------------------------------------------------------------------- store + scene IO

// Resolves once a document the person just created is in the lists (or after a while), so a screen never shows
// "no room yet" in between, and a second tap on 部屋を作る cannot make a second room.
const arrivals = new Set();
function whenShown(name, id, ms = 4000) {
  if (storeData?.[name]?.some((d) => d.id === id)) return Promise.resolve();
  return new Promise((resolve) => {
    const w = { name, id };
    w.done = () => {
      arrivals.delete(w);
      clearTimeout(w.timer);
      resolve();
    };
    w.timer = setTimeout(w.done, ms);
    arrivals.add(w);
  });
}

function onStoreData(snap) {
  storeData = snap;
  const becameReady = !!snap.ready && !state.ready;
  state.ready = !!snap.ready;
  if (store) {
    state.canWrite = !!store.canWrite;
    state.canUpload = !!store.canUpload;
    state.revoked = !!store.revoked;
  }
  if (becameReady) {
    state.loadError = null;
    state.rooms = snap.rooms;
    state.roomId = initialRoomId();
    state.selection = EMPTY_SELECTION;
    cameraIntent = 'overview-instant';
  }
  refresh();
  for (const w of [...arrivals]) if (snap[w.name]?.some((d) => d.id === w.id)) w.done();
}

function onStoreStatus(patch = {}) {
  if (patch.revoked) state.revoked = true;
  if (patch.revoked && !state.ready) state.loadError = MSG.revoked;
  if (typeof patch.live === 'boolean') state.live = patch.live;
  if (patch.canUpload === false) state.canUpload = false;
  if (patch.revoked || patch.canWrite === false) {
    state.canWrite = false;
    state.canUpload = false;
    if (state.mode === 'edit') {
      state.mode = 'view';
      state.cameraPreset = 'perspective';
      cameraIntent = state.selection.furnitureId ? 'focus' : 'overview';
    }
  }
  if (patch.error) {
    if (state.ready) notify(patch.error.message, 'error');
    else state.loadError = patch.error.message || MSG.loadFailed;
  }
  refresh();
}

const sceneCallbacks = {
  onTap({ furnitureId, cellId } = {}) {
    if (state.mode !== 'view' || !furnitureId) return;
    if (cellId) actions.selectCell(furnitureId, cellId);
    else actions.selectFurniture(furnitureId);
  },
  onTapEmpty() {
    const s = state.selection;
    if (state.mode === 'edit') {
      if (s.furnitureId) actions.selectFurniture(null);
    } else if (s.furnitureId || s.itemId) {
      goOverview();
    }
  },
  onEditSelect(furnitureId) {
    if (state.mode === 'edit') actions.selectFurniture(furnitureId ?? null);
  },
  onFurnitureDragEnd(furnitureId, pos) {
    actions.moveFurniture(furnitureId, pos).catch(reportError);
  },
  // A handle of the room dragged in 3D (design 2026-11-11 §1B): the editor works out and saves the change.
  onRoomEdit(change) {
    return state.mode === 'edit' && editor?.sceneEdit ? editor.sceneEdit(change) : null;
  },
  // An edge of the room tapped in 3D (design 2026-11-20): the editor opens its number there.
  onRoomEdgeTap(edge) {
    if (state.mode === 'edit') editor?.sceneEdgeTap?.(edge);
  },
  // A handle of the selected piece pulled (design 2026-11-18 §1): shown when the size fields would take it; false
  // keeps the last one shown. Let go: saved as one change (or dropped when `commit` is false).
  onFurnitureResize(furnitureId, patch) {
    if (state.mode !== 'edit' || actions.resizeProblem(furnitureId, patch)) return false;
    try { actions.previewFurniture(furnitureId, patch); } catch { return false; }
    return true;
  },
  // A handle or a door or window grabbed in 3D: the editor's −/+ or arrow steps still waiting are saved first, so the
  // two never write over each other.
  onGrabStart() {
    grabRoomId = state.roomId;
    if (editor?.flushSteps) safely('editor.flushSteps', () => editor.flushSteps());
  },
  // `patch` is what the scene showed last (null: nothing changed).
  onFurnitureResizeEnd(furnitureId, commit, patch) {
    // the preview goes first: updateFurniture compares with the piece as shown (as the editor's size steps do)
    try { actions.previewFurniture(furnitureId, null); } catch { /* nothing shown */ }
    if (commit && patch && state.mode === 'edit') actions.updateFurniture(furnitureId, { ...patch }).catch(reportError);
  },
  // A door or window tapped in the edit mode: picked in the shape view; dragged: moved along its wall (and up or down,
  // a window), saved when let go (design 2026-11-18 §2).
  onOpeningTap(openingId) {
    if (state.mode === 'edit' && editor) safely('editor.pickOpening', () => editor.pickOpening(openingId));
  },
  onOpeningDrag(openingId, to) {
    if (state.mode !== 'edit' || !grabRoomId || grabRoomId !== state.roomId) return null;
    try { return actions.previewOpening(grabRoomId, openingId, to); } catch { return null; }
  },
  // `shown` ({ offset, sill }) is where the scene showed it last (null: never moved). The room is the one it was
  // grabbed in, even when another is open by now (its preview is dropped there).
  onOpeningDragEnd(openingId, commit, shown) {
    const roomId = grabRoomId;
    grabRoomId = null;
    if (!roomId) return;
    const pv = openingPreviews.get(roomId);
    const patch = shown ?? pv?.patch;
    if (!commit || !patch || state.mode !== 'edit' || roomId !== state.roomId) {
      actions.previewOpening(roomId, openingId, null);
      return;
    }
    actions.updateOpening(roomId, openingId, Object.fromEntries(OPENING_KEYS.filter((k) => patch[k] != null).map((k) => [k, patch[k]]))).catch(reportError)
      .finally(() => { if (openingPreviews.get(roomId) === pv) actions.previewOpening(roomId, openingId, null); });
  },
};

// The room's handles in 3D: on while the editor says so (it shows the room or its shape, no piece picked).
let handlesOn = false;
function pushHandles(on) {
  handlesOn = !!on;
  if (scene) safely('scene.setRoomHandles', () => scene.setRoomHandles?.(handlesOn));
}

// 家具 or 部屋 in 編集モード (design 2026-11-19): while the room is edited the 3D view shows the pieces faint and does
// not pick them.
let editPart = 'furniture';
function pushPart(p) {
  editPart = p === 'room' ? 'room' : 'furniture';
  if (scene) safely('scene.setEditPart', () => scene.setEditPart?.(editPart));
}

// ---------------------------------------------------------------------------------- environment

function detectShort() {
  const mq = matchMediaSafe(SHORT_QUERY);
  if (mq) return mq.matches;
  const w = globalThis.innerWidth ?? 0, h = globalThis.innerHeight ?? 0;
  return w > h && h <= 540 && w >= 560;
}

function detectLayout() {
  const mq = matchMediaSafe(DESKTOP_QUERY);
  if (mq) return mq.matches ? 'desktop' : 'mobile';
  return (globalThis.innerWidth ?? 0) >= 900 ? 'desktop' : 'mobile';
}

function detectTheme() {
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr === 'light' || attr === 'dark') return attr;
  return matchMediaSafe(DARK_QUERY)?.matches ? 'dark' : 'light';
}

function watchEnvironment() {
  const relayout = () => {
    const layout = detectLayout();
    const short = detectShort();
    if (layout !== state.layout || short !== state.short) {
      state.layout = layout;
      state.short = short;
      refresh();
    }
  };
  const retheme = () => {
    const theme = detectTheme();
    if (theme !== state.theme) {
      state.theme = theme;
      refresh();
    }
  };
  onMediaChange(matchMediaSafe(DESKTOP_QUERY), relayout);
  onMediaChange(matchMediaSafe(SHORT_QUERY), relayout);
  globalThis.addEventListener?.('resize', relayout);
  onMediaChange(matchMediaSafe(DARK_QUERY), retheme);
  if (typeof MutationObserver === 'function') {
    new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
}

// ------------------------------------------------------------------------------------------- boot

function loadModule(path) {
  return import(path).catch((err) => {
    console.error(`[main] ${path} failed to load`, err);
    return null;
  });
}

async function create(label, factory) {
  try {
    return (await factory()) ?? null;
  } catch (err) {
    console.error(`[main] ${label} failed to start`, err);
    return null;
  }
}

function showFatal(message) {
  const panel = document.getElementById('panel');
  if (!panel) return;
  panel.hidden = false;
  panel.setAttribute('role', 'alert');
  panel.textContent = message;
}

async function startUI() {
  const mod = await loadModule('./ui.js');
  ui = mod?.createUI
    ? await create('ui', () => mod.createUI(appEl, { actions, model, onInsets: actions.setInsets }))
    : null;
  if (!ui) {
    showFatal(MSG.uiFailed);
    return null;
  }
  for (const [message, kind] of toastQueue.splice(0)) notify(message, kind);
  flush(); // first paint now, not a microtask later
  return ui;
}

async function startEditor(uiReady) {
  const [mod, readyUi] = await Promise.all([loadModule('./editor.js'), uiReady]);
  if (!mod?.createEditor || !readyUi) return;
  const root = safely('ui.getEditorRoot', () => readyUi.getEditorRoot());
  if (!root) return;
  editor = await create('editor', () => mod.createEditor(root, { actions, model, ui: readyUi, onHandles: pushHandles, onPart: pushPart }));
  scheduleRender();
}

async function startScene(stageEl) {
  const mod = await loadModule('./scene.js');
  scene = mod?.createScene && stageEl ? await create('scene', () => mod.createScene(stageEl, sceneCallbacks)) : null;
  state.sceneStatus = scene ? 'ready' : 'failed';
  if (scene) {
    pushed = {};
    cameraIntent = state.selection.furnitureId && state.mode === 'view' ? 'focus' : 'overview-instant';
    safely('scene.setViewportInsets', () => scene.setViewportInsets({ ...insets }));
    pushHandles(handlesOn);
    pushPart(editPart);
  } else {
    notify(MSG.sceneFailed, 'error');
  }
  refresh();
}

async function startStore() {
  const s = await createStore({ onStatus: onStoreStatus }).catch((err) => {
    console.error('[main] store failed to start', err);
    return null;
  });
  if (!s) {
    state.loadError = MSG.loadFailed;
    refresh();
    return;
  }
  store = s;
  state.storeKind = s.kind;
  state.storePersistent = s.persistent !== false;
  state.canWrite = !!s.canWrite;
  state.canUpload = !!s.canUpload;
  state.revoked = !!s.revoked;
  s.subscribe(onStoreData);
  refresh();
}

// The downloads capability, resolved next to the store: files leave the page only through it (SPEC §1).
// state.canDownload is null until it answers; with no window.claude it is false at once (no await on that way).
async function startDownloads() {
  const claude = globalThis.claude;
  let ns = null;
  if (claude && typeof claude.use === 'function') {
    try {
      ns = (await claude.use('downloads')) ?? null;
    } catch (err) {
      console.warn('[main] claude.use("downloads") failed', err);
    }
  }
  downloads = ns && typeof ns.save === 'function' ? ns : null;
  state.canDownload = !!downloads;
  refresh();
}

function boot() {
  appEl = document.getElementById('app') ?? document.body;
  if (!document.documentElement.lang) document.documentElement.lang = 'ja';
  state.layout = detectLayout();
  state.short = detectShort();
  state.theme = detectTheme();
  watchEnvironment();
  syncDom();
  globalThis.__shimai = {
    getState: () => state,
    actions,
    model,
    sceneCallbacks, // lets tests simulate 3D taps/drags without WebGL
    get scene() { return scene; },
    get ui() { return ui; },
    get store() { return store; },
    get editor() { return editor; },
  };
  const uiReady = startUI().catch((err) => {
    console.error('[main] ui start failed', err);
    return null;
  });
  startEditor(uiReady).catch((err) => console.error('[main] editor start failed', err));
  startScene(document.getElementById('stage')).catch((err) => console.error('[main] scene start failed', err));
  startStore().catch((err) => console.error('[main] store start failed', err));
  downloadsAnswer = startDownloads().catch((err) => {
    console.error('[main] downloads start failed', err);
    if (state.canDownload !== null) return;
    downloads = null;
    state.canDownload = false;
    safely('refresh', refresh);
  });
}

boot();
