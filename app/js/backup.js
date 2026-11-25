// 物の一覧 (CSV) and backups (one ZIP: backup.json + photos/). Pure: no DOM and no store. The controller (js/main.js)
// reads the photos, hands the files to the downloads capability and writes a restore one step at a time.
// Errors are plain { code, message } objects (the message is English, for logs; the controller shows its own):
//   not_backup  not a しまいどころ backup (not a ZIP, no backup.json, not JSON, another app, a broken collection, …)
//   too_new     made by a newer version of the app
//   too_large   over the ZIP reader's limits
//   unreadable  the file itself could not be read
import {
  ITEM_STATUS, UNPLACED, effectiveRoomId, findCell, furnitureTitle, isOrphan, itemStatus, normalizeRecord,
  orderBySupport, sortRooms, storageCells,
} from './model.js';
import { createZip, readZip } from './zip.js';

// Re-exported so that a backup needs this one module (js/zip.js comes with it).
export { createZip };

export const BACKUP_APP = 'shimaidokoro';
export const BACKUP_KIND = 'backup';
export const BACKUP_VERSION = 1;

const MANIFEST = 'backup.json';
const COLLECTIONS = ['rooms', 'furniture', 'items', 'templates'];
const RESTORE_ORDER = ['rooms', 'furniture', 'templates', 'items']; // a piece's room and a thing's piece come first
const DOC_ID = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;  // a db document id (path segment)
const PHOTO_ID = /^[\w-][\w.-]{0,199}$/;         // an item's photo (model.normalizeRecord)
const CSV_HEADER = ['名前', '部屋', '家具', '場所（段）', 'メモ', '状態', '貸した相手', '日付', '写真の有無', '登録日'];
const STORED = 'しまってある';
const NO_ROOM_NAME = '名前のない部屋';
const EXT_OF_TYPE = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const TYPE_OF_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const validId = (id) => typeof id === 'string' && DOC_ID.test(id) && id !== '.' && id !== '..';
const pad = (n) => String(n).padStart(2, '0');
const localDate = (ms, sep) => {
  const d = new Date(ms);
  return `${d.getFullYear()}${sep}${pad(d.getMonth() + 1)}${sep}${pad(d.getDate())}`;
};
const compareJa = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'ja');
const backupError = (code, message) => ({ code, message });
const notBackup = (why) => backupError('not_backup', `not a しまいどころ backup: ${why}`);

// ------------------------------------------------------------------------------------- file names

// The local date as 'YYYY-MM-DD'.
export function dateStamp(ms = Date.now()) {
  return localDate(finite(ms) ? ms : Date.now(), '-');
}

export function csvFileName(ms) {
  return `しまいどころ_物の一覧_${dateStamp(ms)}.csv`;
}

export function backupFileName(ms) {
  return `しまいどころ_バックアップ_${dateStamp(ms)}.zip`;
}

// -------------------------------------------------------------------------------------------- CSV

// One field. A value Excel would take for a formula (=, +, -, @, a tab or CR first) gets a leading ' ; a value with
// a quote, comma or line break is quoted, quotes doubled.
export function csvCell(value) {
  if (value == null) return '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const csvDate = (ms) => (finite(ms) && ms > 0 ? localDate(ms, '/') : '');
const roomTitle = (room) => (typeof room?.name === 'string' && room.name.trim() ? room.name : NO_ROOM_NAME);
const createdOf = (item) => (finite(item?.createdAt) ? item.createdAt : 0);
const byRegistration = (a, b) => createdOf(a) - createdOf(b) || compareJa(a.name, b.name);

// The things of one room (or of no known room) in place order: by piece (each support followed by what rests on
// it), cell, registration, name; the things whose place is gone after the others.
function placeOrder(items, pieces, byId) {
  const pieceAt = new Map(orderBySupport(pieces, byId).map((f, i) => [f.id, i]));
  const cellsOf = new Map();
  const cellAt = (f, cellId) => {
    let cells = cellsOf.get(f.id);
    if (!cells) {
      cells = new Map(storageCells(f).map((c, i) => [c.id, i]));
      cellsOf.set(f.id, cells);
    }
    return cells.get(cellId) ?? cells.size;
  };
  const placed = [];
  const orphans = [];
  for (const item of items) {
    if (isOrphan(item, byId)) {
      orphans.push(item);
    } else {
      const f = byId.get(item.furnitureId);
      placed.push({ item, piece: pieceAt.get(f.id) ?? pieceAt.size, cell: cellAt(f, item.cellId) });
    }
  }
  placed.sort((a, b) => a.piece - b.piece || a.cell - b.cell || byRegistration(a.item, b.item));
  return [...placed.map((p) => p.item), ...orphans.sort(byRegistration)];
}

function csvRow(item, byId, roomById) {
  const f = item.furnitureId ? byId.get(item.furnitureId) : undefined;
  const room = roomById.get(effectiveRoomId(item, byId));
  const status = itemStatus(item);
  return [
    item.name,
    room ? roomTitle(room) : '',
    f ? furnitureTitle(f, byId) : '',
    isOrphan(item, byId) ? UNPLACED : findCell(f, item.cellId).label,
    item.note,
    status ? ITEM_STATUS[status].label : STORED,
    status === 'lent' ? item.lentTo : '',
    status ? csvDate(item.statusSince) : '',
    item.photo ? 'あり' : 'なし',
    csvDate(item.createdAt),
  ].map(csvCell).join(',');
}

// Every thing of every room as one CSV file (a string): UTF-8 with a BOM first (Excel then reads the Japanese),
// CRLF after every line, a header row. Rooms in sortRooms order, the things of no known room last.
// The second argument ({ now }) is taken as the design writes it; every date in the file is a full local date
// (YYYY/MM/DD), so nothing here depends on the current time.
export function itemsCsv({ rooms = [], furniture = [], items = [] } = {}, _options = {}) {
  const pieces = (furniture || []).filter(Boolean);
  const byId = new Map(pieces.map((f) => [f.id, f]));
  const roomList = sortRooms((rooms || []).filter(Boolean));
  const roomById = new Map(roomList.map((r) => [r.id, r]));
  const groups = new Map(roomList.map((r) => [r.id, []]));
  const lost = [];
  for (const item of items || []) {
    if (item) (groups.get(effectiveRoomId(item, byId)) ?? lost).push(item);
  }
  const lines = [CSV_HEADER.join(',')];
  const add = (list, roomPieces) => {
    for (const item of placeOrder(list, roomPieces, byId)) lines.push(csvRow(item, byId, roomById));
  };
  for (const room of roomList) add(groups.get(room.id), pieces.filter((f) => f.roomId === room.id));
  add(lost, pieces.filter((f) => !roomById.has(f.roomId)));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// ------------------------------------------------------------------------------------------ backup

// Where a photo goes in the ZIP: 'photos/<id>.jpg' (.png, .webp, .gif by its MIME type).
export function photoPath(id, type) {
  const t = String(type ?? '').toLowerCase().split(';')[0].trim();
  return `photos/${id}.${EXT_OF_TYPE[t] ?? 'jpg'}`;
}

function recordsOf(list) {
  const out = {};
  for (const record of list || []) {
    if (!record || !validId(record.id)) continue;
    const { id, ...body } = record;
    out[id] = body;
  }
  return out;
}

const countsOf = (data, photos) => ({
  rooms: Object.keys(data.rooms).length,
  furniture: Object.keys(data.furniture).length,
  items: Object.keys(data.items).length,
  templates: Object.keys(data.templates).length,
  photos,
});

// The backup of these records (as the store holds them, with ids) and of the photos that could be read
// (Map(assetId → Blob)) → { manifest, entries }: the entries go to createZip (backup.json, then one file per photo,
// the Blob as it is); the manifest is what backup.json holds.
export function buildBackup({ rooms = [], furniture = [], items = [], templates = [] } = {}, { createdAt, photos } = {}) {
  const data = { rooms: recordsOf(rooms), furniture: recordsOf(furniture), items: recordsOf(items), templates: recordsOf(templates) };
  const files = [];
  const listed = {};
  for (const [id, blob] of photos instanceof Map ? photos : []) {
    if (typeof id !== 'string' || !PHOTO_ID.test(id) || !(blob instanceof Blob) || !blob.size) continue;
    listed[id] = photoPath(id, blob.type);
    files.push({ name: listed[id], data: blob });
  }
  const manifest = {
    app: BACKUP_APP,
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    createdAt: finite(createdAt) && createdAt > 0 ? createdAt : Date.now(),
    counts: countsOf(data, files.length),
    ...data,
    photos: listed,
  };
  const json = JSON.stringify(manifest, null, 2);
  return { manifest: JSON.parse(json), entries: [{ name: MANIFEST, data: new TextEncoder().encode(json) }, ...files] };
}

// backup.json at the root, or the only one a folder down (a backup unzipped and zipped again): its folder.
function folderOf(files) {
  if (files.has(MANIFEST)) return '';
  const found = [...files.keys()].filter((name) => /^[^/]+\/backup\.json$/.test(name));
  if (found.length !== 1) throw notBackup(found.length ? 'more than one backup.json' : 'no backup.json');
  return found[0].slice(0, -MANIFEST.length);
}

function typeOfPath(path) {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  return TYPE_OF_EXT[ext] ?? '';
}

// A backup ZIP (Blob, ArrayBuffer or Uint8Array) → { manifest, photos: Map(assetId → Blob) }. The manifest is checked
// (app, kind, version, date, collections, ids) and its counts are what it really holds: the photos that are in the
// ZIP and not empty (one missing is left out, not an error).
export async function parseBackup(input) {
  let files;
  try {
    files = await readZip(input);
  } catch (err) {
    if (err?.code === 'too_large' || err?.code === 'unreadable') throw err;
    throw notBackup(err?.message || 'not a ZIP');
  }
  const folder = folderOf(files);
  let manifest;
  try {
    manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(files.get(folder + MANIFEST)));
  } catch {
    throw notBackup('backup.json is not JSON');
  }
  if (!isPlainObject(manifest) || manifest.app !== BACKUP_APP || manifest.kind !== BACKUP_KIND) {
    throw notBackup('another app or kind');
  }
  const { version, createdAt } = manifest;
  if (!Number.isInteger(version) || version < 1) throw notBackup('no version');
  if (version > BACKUP_VERSION) throw backupError('too_new', `made by a newer version (${version})`);
  if (!finite(createdAt) || createdAt <= 0) throw notBackup('no date');
  const data = {};
  for (const c of COLLECTIONS) {
    const records = c === 'templates' && manifest[c] === undefined ? {} : manifest[c];
    if (!isPlainObject(records)) throw notBackup(`${c} is not a collection`);
    for (const [id, record] of Object.entries(records)) {
      if (!validId(id)) throw notBackup(`${c} has an id that is not one`);
      if (!isPlainObject(record)) throw notBackup(`${c}/${id} is not a record`);
    }
    data[c] = records;
  }
  const listed = {};
  const photos = new Map();
  for (const [id, path] of Object.entries(isPlainObject(manifest.photos) ? manifest.photos : {})) {
    if (typeof path !== 'string' || !path) continue;
    listed[id] = path;
    const bytes = files.get(folder + path);
    if (bytes?.length) photos.set(id, new Blob([bytes], { type: typeOfPath(path) }));
  }
  return {
    manifest: {
      app: BACKUP_APP, kind: BACKUP_KIND, version, createdAt, counts: countsOf(data, photos.size), ...data, photos: listed,
    },
    photos,
  };
}

// ----------------------------------------------------------------------------------------- restore

// JSON with sorted keys at every depth, so key order is never a difference.
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

function bodyOf(collection, record) {
  const { id, ...body } = normalizeRecord(collection, record);
  return body;
}

// What a restore writes: every record of the backup (normalised) that differs from its current version (`current`:
// { rooms, furniture, items, templates } as the store holds them) — gone, or changed since — as
// steps [{ collection, id, body }] in the order rooms → furniture → templates → items (a piece resting on another
// after the others); unchanged = the records already equal; total = all records in the backup. Records added after
// the backup are not part of it, so nothing touches them.
export function planRestore(manifest, current = {}) {
  const steps = [];
  let unchanged = 0;
  let total = 0;
  for (const c of RESTORE_ORDER) {
    const present = new Map();
    for (const record of current?.[c] || []) if (record) present.set(record.id, record);
    const list = [];
    for (const [id, record] of Object.entries(manifest?.[c] ?? {})) {
      total += 1;
      const body = bodyOf(c, record);
      const cur = present.get(id);
      if (cur && stable(bodyOf(c, cur)) === stable(body)) unchanged += 1;
      else list.push({ collection: c, id, body });
    }
    if (c === 'furniture') list.sort((a, b) => (a.body.restsOn ? 1 : 0) - (b.body.restsOn ? 1 : 0));
    steps.push(...list);
  }
  return { steps, unchanged, total };
}
