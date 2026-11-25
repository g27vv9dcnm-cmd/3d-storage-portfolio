// ZIP files for backups. Pure: no DOM, no dependencies (Blob, TextEncoder and DecompressionStream only).
// The writer makes "stored" entries with UTF-8 names; the reader also takes deflated entries and data descriptors,
// i.e. what Windows (圧縮フォルダー), macOS and most other tools make when someone zips a backup again by hand.
// No ZIP64 and no encryption. Errors are plain { code, message } objects (the message is English, for logs):
//   not_zip    not a ZIP this reader can read: truncated, encrypted, ZIP64, another method, a CRC mismatch, …
//   too_large  over a limit (the reader's, which the writer keeps too) or too big without ZIP64 (writer)
//   unreadable the Blob itself could not be read (the file went away, no permission, …)

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const FLAG_UTF8 = 0x0800;                     // general-purpose bit 11: the name is UTF-8
const FLAG_ENCRYPTED = 0x0001 | 0x0040 | 0x2000; // encrypted, strong encryption, masked local headers
const VERSION = 20;                           // 2.0 (made by MS-DOS, needed to extract)
const MAX_U16 = 0xffff;
const MAX_U32 = 0xffffffff;
const MiB = 1024 * 1024;
const DEFAULT_LIMITS = Object.freeze({ maxEntries: 20000, maxEntrySize: 64 * MiB, maxTotalSize: 1.5 * 1024 * MiB });

const zipError = (code, message) => ({ code, message });
const notZip = (why) => zipError('not_zip', `not a readable ZIP: ${why}`);
const tooLarge = (why) => zipError('too_large', why);

// ------------------------------------------------------------------------------------------- crc32

let crcTables = null;

// Slicing-by-8 tables: [k * 256 + n] = CRC of byte n followed by k zero bytes.
function tables() {
  if (crcTables) return crcTables;
  const t = new Uint32Array(8 * 256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  for (let n = 0; n < 256; n++) {
    let c = t[n];
    for (let k = 1; k < 8; k++) {
      c = t[c & 0xff] ^ (c >>> 8);
      t[k * 256 + n] = c;
    }
  }
  crcTables = t;
  return t;
}

function toBytes(data) {
  if (data instanceof Uint8Array) return data;
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (Object.prototype.toString.call(data) === '[object ArrayBuffer]') return new Uint8Array(data);
  return null;
}

// CRC-32 (IEEE 802.3, as in ZIP and PNG) of a Uint8Array (or any ArrayBufferView / ArrayBuffer) → unsigned 32-bit.
export function crc32(bytes) {
  const b = toBytes(bytes);
  if (!b) throw new TypeError('crc32 needs a Uint8Array');
  const t = tables();
  const n = b.length;
  let c = -1;
  let i = 0;
  for (; i + 8 <= n; i += 8) {
    const one = (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) ^ c;
    const two = b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24);
    c = t[1792 + (one & 0xff)] ^ t[1536 + ((one >>> 8) & 0xff)] ^ t[1280 + ((one >>> 16) & 0xff)] ^ t[1024 + (one >>> 24)]
      ^ t[768 + (two & 0xff)] ^ t[512 + ((two >>> 8) & 0xff)] ^ t[256 + ((two >>> 16) & 0xff)] ^ t[two >>> 24];
  }
  for (; i < n; i++) c = t[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

// ------------------------------------------------------------------------------------------ writer

// MS-DOS date and time (local time, 2-second steps), clamped to 1980–2107.
function dosDateTime(date) {
  const d = date instanceof Date || typeof date === 'number' ? new Date(date) : new Date();
  const at = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = at.getFullYear();
  if (year < 1980) return { time: 0, day: (1 << 5) | 1 };
  if (year > 2107) return { time: (23 << 11) | (59 << 5) | 29, day: (127 << 9) | (12 << 5) | 31 };
  return {
    time: (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
    day: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  };
}

// An entry's contents: the part that goes into the Blob as it is, and its bytes for the CRC.
async function entryData(data) {
  if (typeof data === 'string') {
    const bytes = new TextEncoder().encode(data);
    return { part: bytes, bytes };
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return { part: data, bytes: new Uint8Array(await data.arrayBuffer()) };
  }
  const bytes = toBytes(data);
  if (!bytes) throw new TypeError('createZip: an entry needs data (Uint8Array, ArrayBuffer, Blob or string)');
  return { part: bytes, bytes };
}

// [{ name, data }] → Promise<Blob> ('application/zip'): stored entries (method 0), UTF-8 names, CRC-32, the DOS
// date and time of `date` (default now). A Blob's bytes are read once for the CRC; the Blob itself goes into the
// ZIP, so large photos are not copied again. It makes no ZIP that readZip with the same `limits` would refuse: past
// maxEntries entries, an entry over maxEntrySize, or a file (entries and headers) over maxTotalSize — and never one
// that would need ZIP64 — it rejects { code: 'too_large' }.
export async function createZip(entries, { date, limits } = {}) {
  if (!Array.isArray(entries)) throw new TypeError('createZip: entries must be an array');
  const lim = limitsOf(limits);
  if (entries.length >= MAX_U16) throw tooLarge(`${entries.length} entries would need ZIP64`);
  if (entries.length > lim.maxEntries) throw tooLarge(`${entries.length} entries (at most ${lim.maxEntries})`);
  const { time, day } = dosDateTime(date);
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = entry?.name;
    if (typeof name !== 'string' || !name) throw new TypeError('createZip: every entry needs a name');
    const nameBytes = encoder.encode(name);
    if (nameBytes.length > MAX_U16) throw new TypeError('createZip: a name is too long');
    const { part, bytes } = await entryData(entry.data);
    const size = bytes.length;
    if (size >= MAX_U32) throw tooLarge(`"${name}" would need ZIP64`);
    if (size > lim.maxEntrySize) throw tooLarge(`"${name}" is ${size} bytes (at most ${lim.maxEntrySize})`);
    const crc = crc32(bytes);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, SIG_LOCAL, true);
    lv.setUint16(4, VERSION, true);
    lv.setUint16(6, FLAG_UTF8, true);
    lv.setUint16(8, 0, true);               // stored
    lv.setUint16(10, time, true);
    lv.setUint16(12, day, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);           // compressed = uncompressed
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);              // no extra field
    local.set(nameBytes, 30);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, SIG_CENTRAL, true);
    cv.setUint16(4, VERSION, true);         // made by
    cv.setUint16(6, VERSION, true);         // needed
    cv.setUint16(8, FLAG_UTF8, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, day, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    // extra 30, comment 32, disk 34, internal attributes 36, external attributes 38: all 0
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);

    parts.push(local, part);
    central.push(cd);
    offset += local.length + size;
    if (offset >= MAX_U32) throw tooLarge('the archive would need ZIP64');
    if (offset > lim.maxTotalSize) throw tooLarge(`more than ${lim.maxTotalSize} bytes in all`);
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  if (offset + cdSize >= MAX_U32) throw tooLarge('the archive would need ZIP64');
  if (offset + cdSize + 22 > lim.maxTotalSize) throw tooLarge(`more than ${lim.maxTotalSize} bytes in all`);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, SIG_END, true);
  // disk numbers 4 and 6: 0
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  // comment length 20: 0
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

// ------------------------------------------------------------------------------------------ reader

function limitsOf(limits) {
  const out = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    const v = limits?.[key];
    if (typeof v === 'number' && v >= 0) out[key] = v;
  }
  return out;
}

// A ZIP file bigger than this cannot hold entries within the total limit (headers and deflate overhead included).
const fileLimit = (lim) => lim.maxTotalSize * 1.01 + 16 * MiB;

async function inputBytes(input, lim) {
  let bytes = toBytes(input);
  if (!bytes && typeof Blob !== 'undefined' && input instanceof Blob) {
    if (input.size > fileLimit(lim)) throw tooLarge('the file is larger than the limits allow');
    try {
      bytes = new Uint8Array(await input.arrayBuffer());
    } catch (err) {
      throw zipError('unreadable', `the file could not be read (${err?.message || err})`);
    }
  }
  if (!bytes) throw notZip('not a Blob, ArrayBuffer or Uint8Array');
  if (bytes.length > fileLimit(lim)) throw tooLarge('the file is larger than the limits allow');
  return bytes;
}

// The end of central directory record, searched back from the end over a comment of up to 64 KiB. A record whose
// comment reaches exactly to the end of the file wins (a comment can contain the signature too); otherwise the last
// plausible one (some tools leave bytes after it).
function findEnd(bytes, v) {
  const len = bytes.length;
  if (len < 22) throw notZip('too short');
  const lowest = Math.max(0, len - 22 - MAX_U16);
  let fallback = null;
  for (let i = len - 22; i >= lowest; i--) {
    if (bytes[i] !== 0x50 || v.getUint32(i, true) !== SIG_END) continue;
    const commentLen = v.getUint16(i + 20, true);
    if (i + 22 + commentLen > len) continue;
    const end = {
      at: i,
      disk: v.getUint16(i + 4, true),
      cdDisk: v.getUint16(i + 6, true),
      onDisk: v.getUint16(i + 8, true),
      count: v.getUint16(i + 10, true),
      cdSize: v.getUint32(i + 12, true),
      cdOffset: v.getUint32(i + 16, true),
    };
    if (!plausibleEnd(end, v, len)) continue;
    if (i + 22 + commentLen === len) return end;
    fallback ??= end;
  }
  if (fallback) return fallback;
  throw notZip('no end of central directory record (not a ZIP, cut short, split or ZIP64)');
}

function plausibleEnd(end, v, len) {
  if (end.disk !== 0 || end.cdDisk !== 0 || end.onDisk !== end.count) return false;      // split archives
  if (end.count === MAX_U16 || end.cdSize === MAX_U32 || end.cdOffset === MAX_U32) return false; // ZIP64
  if (end.cdOffset + end.cdSize > end.at) return false;
  if (end.count === 0) return end.cdSize === 0;
  return end.cdOffset + 46 <= len && v.getUint32(end.cdOffset, true) === SIG_CENTRAL;
}

// Names are UTF-8 when bit 11 says so, and also without it when the bytes are UTF-8: macOS writes UTF-8 without the
// flag, and plain ASCII (every name a backup has) reads the same either way. Other bytes are what Explorer's
// 圧縮フォルダー writes on Japanese Windows: CP932, whose trail byte 0x5C (予, ソ, 表 …) is not a backslash.
// Backslashes from old Windows tools become slashes.
const nameDecoder = new TextDecoder('utf-8');
const strictUtf8 = new TextDecoder('utf-8', { fatal: true });
const windowsDecoder = (() => {
  try { return new TextDecoder('shift_jis'); } catch { return null; } // CP932 (WHATWG shift_jis)
})();
function decodeName(bytes, flags) {
  let name;
  if (flags & FLAG_UTF8 || !windowsDecoder) {
    name = nameDecoder.decode(bytes);
  } else {
    try {
      name = strictUtf8.decode(bytes);
    } catch {
      name = windowsDecoder.decode(bytes);
    }
  }
  return name.replace(/\\/g, '/');
}

// The central directory, checked and limited before anything is extracted. Folders and macOS's __MACOSX/ are left
// out (and not looked into).
function directory(bytes, v, end, lim) {
  if (end.count > lim.maxEntries) throw tooLarge(`${end.count} entries (at most ${lim.maxEntries})`);
  const entries = [];
  const names = new Set();
  let total = 0;
  let p = end.cdOffset;
  const stop = end.cdOffset + end.cdSize;
  for (let i = 0; i < end.count; i++) {
    if (p + 46 > stop || v.getUint32(p, true) !== SIG_CENTRAL) throw notZip('broken central directory');
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const compSize = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const next = p + 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    const disk = v.getUint16(p + 34, true);
    const localOffset = v.getUint32(p + 42, true);
    if (next > stop) throw notZip('broken central directory');
    const name = decodeName(bytes.subarray(p + 46, p + 46 + nameLen), flags);
    p = next;
    if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
    if (flags & FLAG_ENCRYPTED) throw notZip(`"${name}" is encrypted`);
    if (compSize === MAX_U32 || size === MAX_U32 || localOffset === MAX_U32 || disk !== 0) {
      throw notZip(`"${name}" needs ZIP64 or another disk`);
    }
    if (method !== 0 && method !== 8) throw notZip(`"${name}" uses compression method ${method}`);
    if (method === 0 && compSize !== size) throw notZip(`"${name}" has two sizes`);
    if (names.has(name)) throw notZip(`"${name}" is in it twice`);
    names.add(name);
    if (size > lim.maxEntrySize) throw tooLarge(`"${name}" is ${size} bytes (at most ${lim.maxEntrySize})`);
    total += size;
    if (total > lim.maxTotalSize) throw tooLarge(`more than ${lim.maxTotalSize} bytes in all`);
    entries.push({ name, method, crc, compSize, size, localOffset });
  }
  return entries;
}

// Inflates raw deflate data that should give exactly `size` bytes; stops as soon as it gives more.
async function inflate(raw, size) {
  let reader;
  try {
    reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  } catch (err) {
    throw notZip(`deflate is not supported here (${err?.message || err})`);
  }
  const out = new Uint8Array(size);
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.length > size) throw notZip('an entry is larger than its directory says');
      out.set(value, n);
      n += value.length;
    }
  } catch (err) {
    reader.cancel().catch(() => {});
    throw err?.code === 'not_zip' ? err : notZip(`broken deflate data (${err?.message || err})`);
  }
  if (n !== size) throw notZip('an entry is smaller than its directory says');
  return out;
}

// Blob | ArrayBuffer | Uint8Array → Promise<Map(name → Uint8Array)> in directory order, every entry's CRC checked.
// Stored entries are views into the input's bytes. limits: { maxEntries = 20 000, maxEntrySize = 64 MiB,
// maxTotalSize = 1.5 GiB } (uncompressed; folders and __MACOSX/ count toward maxEntries only).
export async function readZip(input, limits = {}) {
  const lim = limitsOf(limits);
  const bytes = await inputBytes(input, lim);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEnd(bytes, v);
  const entries = directory(bytes, v, end, lim);
  const files = new Map();
  for (const e of entries) {
    const at = e.localOffset;
    if (at + 30 > end.cdOffset || v.getUint32(at, true) !== SIG_LOCAL) throw notZip(`"${e.name}" has no local header`);
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    if (start + e.compSize > end.cdOffset) throw notZip(`"${e.name}" is cut short`);
    const raw = bytes.subarray(start, start + e.compSize);
    const data = e.method === 8 ? await inflate(raw, e.size) : raw;
    if (crc32(data) !== e.crc) throw notZip(`"${e.name}" is damaged (CRC)`);
    files.set(e.name, data);
  }
  return files;
}
