// Data layer: the claude.ai `db` / `assets` / `user` capabilities, with a localStorage fallback ("local" mode).
// Every failure surfaces as { code, message } where `message` is Japanese and ready to show to the user.
import { deepFreeze, newId, normalizeRecord, sortRooms } from './model.js';

const COLLECTIONS = ['rooms', 'furniture', 'items', 'templates']; // templates: マイ家具 (SPEC §13.4)
const LOCAL_KEY = 'shimai.local.v1';
const PHOTO_PREFIX = 'shimai.photo.';
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
// assets codes that mean photos cannot be added on this page at all (assets.d.ts: hide the asset affordances).
const UPLOADS_OFF = new Set(['not_granted', 'capability_disabled', 'capability_removed']);
const MAX_LOCAL_RAW_BYTES = 1024 * 1024; // undecodable photos kept as-is in local mode
const DOC_ID = /^[A-Za-z0-9_\-.~:@+]{1,200}$/; // a document id: one segment of the db's path grammar
const PHOTO_ID = /^[\w-][\w.-]{0,199}$/;       // a photo id as items keep it (model.normalizeRecord)
const PROBES = 4;                              // photos asked for at once when the asset list cannot be read
const KNOWN_DB_CODES = new Set([
  'invalid_argument', 'resource_exhausted', 'quota_exceeded', 'unavailable', 'revoked',
  'not_granted', 'capability_disabled', 'capability_removed', 'transform_error',
]);
// A dropped live subscription is opened again after resubscribeMs, then after each backoffMs step (the last repeats).
const DEFAULT_TIMING = { retryMin: 300, retryMax: 900, resubscribeMs: 2000, backoffMs: [5000, 15000, 30000, 60000] };

const MSG = {
  readOnly: '閲覧のみのため、変更できません。',
  noPermission: 'このページを編集する権限がないため、保存できませんでした。',
  notFound: 'ほかの画面で削除されたため、保存できませんでした。',
  quota: '保存容量がいっぱいです。不要な物や写真を削除してください。',
  localQuota: 'この端末の保存容量がいっぱいです。不要な物や写真を削除してください。',
  busy: '操作が集中しています。少し待ってから、もう一度お試しください。',
  revoked: 'データを利用できなくなりました。ページを開き直してください。',
  unsupportedView: 'この画面ではデータを保存できません。',
  loadFailed: 'データを読み込めませんでした。通信状態を確認して、ページを再読み込みしてください。',
  photoNotAllowed: '写真の追加は編集できる人だけが使えます。',
  photoType: 'この形式の画像は使えません。JPEG・PNG・WebP・GIFの写真を選んでください。',
  photoTooLarge: '写真のサイズが大きすぎます（20MBまで）。別の写真を選んでください。',
  photoInvalid: '写真を読み込めませんでした。別の写真を選んでください。',
  photoQuota: '写真の保存容量がいっぱいです。不要な写真を削除してください。',
  photoAuth: 'ログイン状態を確認できませんでした。ページを再読み込みしてください。',
  photoNotUploader: 'この写真はほかの人が追加したため、削除できません。',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const codeOf = (err) => (err && typeof err === 'object' && typeof err.code === 'string' ? err.code : '');
const storeError = (code, message, cause) => {
  const e = { code, message };
  if (cause !== undefined) Object.defineProperty(e, 'cause', { value: cause, enumerable: false });
  return e;
};
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDocId = (id) => typeof id === 'string' && DOC_ID.test(id) && id !== '.' && id !== '..';
const isPhotoId = (id) => typeof id === 'string' && PHOTO_ID.test(id);

// Strips the record id, undefined values and anything that is not JSON.
function toBody(data) {
  const body = JSON.parse(JSON.stringify(data ?? {}));
  delete body.id;
  return body;
}

// The whole document a restore writes: its own times kept (0 included), now where it has none.
function restoredBody(data) {
  const body = toBody(data);
  const now = Date.now();
  for (const key of ['createdAt', 'updatedAt']) {
    if (typeof body[key] !== 'number' || !Number.isFinite(body[key])) body[key] = now;
  }
  return body;
}

function checkTarget(name, id) {
  if (!COLLECTIONS.includes(name) || !isDocId(id)) {
    throw storeError('invalid_argument', dbMessage('invalid_argument', '保存'));
  }
}

function byCreated(a, b) {
  return (a.createdAt ?? 0) - (b.createdAt ?? 0) || String(a.id).localeCompare(String(b.id));
}

function sortCollection(name, list) {
  return name === 'rooms' ? sortRooms(list) : [...list].sort(byCreated);
}

function dbMessage(code, verb) {
  switch (code) {
    case 'quota_exceeded': return MSG.quota;
    case 'resource_exhausted': return MSG.busy;
    case 'revoked': return MSG.revoked;
    case 'read_only': return MSG.readOnly;
    case 'not_granted':
    case 'capability_disabled':
    case 'capability_removed': return MSG.unsupportedView;
    case 'unavailable': return `通信が不安定なため、${verb}できませんでした。もう一度お試しください。`;
    default: return `${verb}できませんでした。もう一度お試しください。`;
  }
}

function assetMessage(code, op) {
  const verb = op === 'delete' ? '写真を削除' : '写真を保存';
  switch (code) {
    case 'too_large': return MSG.photoTooLarge;
    case 'unsupported_type': return MSG.photoType;
    case 'invalid_request': return op === 'delete' ? `${verb}できませんでした。` : MSG.photoInvalid;
    case 'quota_or_state': return MSG.photoQuota;
    case 'rate_limited': return MSG.busy;
    case 'upstream_auth': return MSG.photoAuth;
    case 'not_uploader': return MSG.photoNotUploader;
    case 'not_granted':
    case 'capability_disabled':
    case 'capability_removed': return MSG.photoNotAllowed;
    case 'store_unavailable': return `通信が不安定なため、${verb}できませんでした。もう一度お試しください。`;
    default: return `${verb}できませんでした。もう一度お試しください。`;
  }
}

// Promise chain per document path so writes to one document never overlap.
function createWriteQueue() {
  const tails = new Map();
  return (key, task) => {
    const run = (tails.get(key) ?? Promise.resolve()).then(task);
    const tail = run.then(() => {}, () => {});
    tails.set(key, tail);
    tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
    return run;
  };
}

async function retryOnce(fn, shouldRetry, timing) {
  try {
    return await fn();
  } catch (err) {
    if (!shouldRetry(codeOf(err))) throw err;
    await sleep(timing.retryMin + Math.random() * (timing.retryMax - timing.retryMin));
    return fn();
  }
}

// ------------------------------------------------------------------------------------------ photos

function imageType(file) {
  const t = String(file?.type || '').toLowerCase().split(';')[0].trim();
  if (t === 'image/jpg' || t === 'image/pjpeg') return 'image/jpeg';
  if (t) return t;
  const ext = /\.([a-z0-9]+)$/i.exec(String(file?.name || ''))?.[1]?.toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }[ext] || '';
}

// Decodes with EXIF orientation applied. <img> first (drawImage honours EXIF in every current engine),
// then createImageBitmap(imageOrientation:'from-image') where there is no DOM.
async function decodeImage(file) {
  if (typeof Image === 'function' && typeof URL !== 'undefined' && URL.createObjectURL) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      if (img.naturalWidth && img.naturalHeight) {
        return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
      }
    } catch { /* fall through */ }
    URL.revokeObjectURL(url);
  }
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close?.() };
    } catch { /* undecodable here */ }
  }
  return null;
}

function makeCanvas(w, h) {
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  return null;
}

function canvasToBlob(canvas, type, quality) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type, quality });
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

// Re-encodes as JPEG (≤ maxSide px, EXIF stripped) or returns null when the browser cannot decode it.
async function downscale(file, maxSide, quality) {
  const img = await decodeImage(file);
  if (!img) return null;
  try {
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = makeCanvas(w, h);
    const ctx = canvas?.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff'; // transparent PNGs would turn black in JPEG
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img.source, 0, 0, w, h);
    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    return blob && blob.size ? blob : null;
  } catch (err) {
    console.warn('[store] photo re-encode failed', err);
    return null;
  } finally {
    img.close();
  }
}

async function preparePhoto(file, { maxSide, quality, rawLimit }) {
  if (typeof Blob === 'undefined' || !(file instanceof Blob) || !file.size) {
    throw storeError('invalid_request', MSG.photoInvalid);
  }
  const out = await downscale(file, maxSide, quality);
  if (out) return out;
  const type = imageType(file);
  if (!PHOTO_TYPES.includes(type)) throw storeError('unsupported_type', MSG.photoType);
  if (file.size > rawLimit) throw storeError('too_large', MSG.photoTooLarge);
  return file.type === type ? file : new Blob([file], { type });
}

async function blobToDataUrl(blob) {
  if (typeof FileReader === 'function') {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(bin)}`;
}

// A photo kept as a data URL (local mode) → its Blob, or null when it is not one.
function dataUrlToBlob(url) {
  const m = /^data:([^,]*),(.*)$/s.exec(typeof url === 'string' ? url : '');
  if (!m) return null;
  const [type, ...params] = m[1].split(';').map((s) => s.trim());
  try {
    let bytes;
    if (params.some((p) => p.toLowerCase() === 'base64')) {
      const bin = atob(m[2].replace(/\s+/g, ''));
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(m[2]));
    }
    return bytes.length ? new Blob([bytes], { type: type.toLowerCase() }) : null;
  } catch {
    return null;
  }
}

// A photo that can be shown but not fetched (a fetch the page may not make): drawn through <img> and a canvas and
// encoded again as JPEG (q 0.92). Null without a DOM or when it does not load.
async function drawPhoto(url) {
  if (typeof Image !== 'function') return null;
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const ctx = w && h ? makeCanvas(w, h)?.getContext('2d') : null;
  if (!ctx) return null;
  try {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await canvasToBlob(ctx.canvas, 'image/jpeg', 0.92);
    return blob && blob.size ? blob : null;
  } catch (err) {
    console.warn('[store] photo could not be drawn again', err);
    return null;
  }
}

// The page's own copy of an asset ('/_blob/<id>', the one path the platform serves to every page): its Blob, null
// when it is gone (404) or empty; drawn instead when the fetch itself fails or is refused.
async function readBlob(id) {
  if (!isPhotoId(id)) return null;
  const url = `/_blob/${id}`;
  if (typeof globalThis.fetch === 'function') {
    try {
      const res = await globalThis.fetch(url);
      if (res.ok) {
        const blob = await res.blob();
        return blob.size ? blob : null;
      }
      if (res.status === 404 || res.status === 410) return null;
      console.warn(`[store] photo ${id} could not be read (HTTP ${res.status})`);
    } catch (err) {
      console.warn(`[store] photo ${id} could not be fetched; drawing it instead`, err);
    }
  }
  return drawPhoto(url);
}

// Which of these assets the page can still GET ('/_blob/<id>': ok → stored, 404 → gone). Any other answer, or no
// answer, leaves it unknown: null.
async function probeBlobs(ids) {
  if (typeof globalThis.fetch !== 'function') return null;
  const queue = ids.filter(isPhotoId);
  const found = new Set();
  let unknown = false;
  const worker = async () => {
    while (queue.length && !unknown) {
      const id = queue.shift();
      try {
        const res = await globalThis.fetch(`/_blob/${id}`);
        try { res.body?.cancel().catch(() => {}); } catch { /* the bytes are not needed */ }
        if (res.ok) found.add(id);
        else if (res.status !== 404 && res.status !== 410) unknown = true;
      } catch {
        unknown = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PROBES, queue.length) }, worker));
  if (unknown) console.warn('[store] could not tell which photos are still stored');
  return unknown ? null : found;
}

const distinctIds = (ids) => [...new Set([...(ids || [])].filter((id) => typeof id === 'string' && id))];

// ------------------------------------------------------------------------------------- createStore

export async function createStore({ claude = globalThis.claude, onStatus, storage, timing } = {}) {
  const t = { ...DEFAULT_TIMING, ...(timing || {}) };
  const status = (patch) => {
    try { onStatus?.(patch); } catch (err) { console.error('[store] onStatus handler failed', err); }
  };
  let caps = { db: null, assets: null, user: null };
  try {
    caps = await resolveCapabilities(claude);
  } catch (err) {
    console.warn('[store] capabilities unavailable', err);
  }
  if (caps.db) {
    try {
      return await createDbStore(caps, status, t);
    } catch (err) {
      console.error('[store] db store failed to start; falling back to this device', err);
    }
  }
  return createLocalStore(storage === undefined ? safeLocalStorage() : storage, status);
}

async function resolveCapabilities(claude) {
  if (!claude || typeof claude.use !== 'function') return { db: null, assets: null, user: null };
  const use = (name) => Promise.resolve()
    .then(() => claude.use(name))
    .then((ns) => ns ?? null, (err) => {
      console.warn(`[store] claude.use("${name}") failed`, err);
      return null;
    });
  const [db, assets, user] = await Promise.all([use('db'), use('assets'), use('user')]);
  return { db, assets, user };
}

function createSubscribers(getSnapshot) {
  const subs = new Set();
  return {
    add(cb) {
      if (typeof cb !== 'function') return () => {};
      subs.add(cb);
      try { cb(getSnapshot()); } catch (err) { console.error('[store] subscriber failed', err); }
      return () => subs.delete(cb);
    },
    emit() {
      const snap = getSnapshot();
      for (const cb of [...subs]) {
        try { cb(snap); } catch (err) { console.error('[store] subscriber failed', err); }
      }
    },
    clear() { subs.clear(); },
  };
}

// ---------------------------------------------------------------------------------------- db mode

async function createDbStore({ db, assets, user }, status, timing) {
  let canWrite = true;
  let canWriteKnown = false;
  let revoked = false;
  let uploadsOff = false; // the assets store refused an upload as not allowed on this page (not_granted and the like)
  if (user && typeof user.can === 'function') {
    try {
      const v = await user.can('data.write');
      if (v === true || v === false) { canWrite = v; canWriteKnown = true; }
    } catch (err) {
      console.warn('[store] user.can failed', err);
    }
  }

  const lists = { rooms: null, furniture: null, items: null, templates: null };
  const recordCache = new WeakMap();
  let snapshot = null;
  const getSnapshot = () => (snapshot ??= Object.freeze({
    ready: COLLECTIONS.every((c) => lists[c] !== null),
    rooms: lists.rooms ?? [],
    furniture: lists.furniture ?? [],
    items: lists.items ?? [],
    templates: lists.templates ?? [],
  }));
  const subscribers = createSubscribers(getSnapshot);

  const toRecord = (name, doc) => {
    let rec = recordCache.get(doc);
    if (!rec) {
      rec = deepFreeze({ ...normalizeRecord(name, doc.data()), id: doc.id });
      recordCache.set(doc, rec);
    }
    return rec;
  };
  const applyDocs = (name, docs) => {
    const list = [];
    for (const doc of docs) if (doc.exists !== false) list.push(toRecord(name, doc));
    lists[name] = Object.freeze(sortCollection(name, list));
    snapshot = null;
    subscribers.emit();
  };

  const unsubs = {};                // name → unsubscribe, or null while that subscription is down
  const failures = Object.fromEntries(COLLECTIONS.map((c) => [c, 0]));
  const timers = {};
  let stopped = false;
  let live = true;                  // false once a subscription has failed twice in a row (until all are back)

  function markRevoked() {
    if (revoked) return;
    revoked = true;
    canWrite = false;
    canWriteKnown = true;
    status({ revoked: true, canWrite: false });
  }

  // Unknown codes count as `unavailable` (db.d.ts); a dead bridge only heals with a fresh onSnapshot.
  const resubscribable = (code) => !code || code === 'unavailable' || !KNOWN_DB_CODES.has(code);
  const retryDelay = (n) => {
    const steps = n <= 1 || !timing.backoffMs?.length ? [timing.resubscribeMs] : timing.backoffMs;
    return steps[Math.min(Math.max(0, n - 2), steps.length - 1)];
  };

  function listen(name) {
    clearTimeout(timers[name]);
    timers[name] = null;
    if (stopped || revoked) return;
    const onNext = (snap) => {
      failures[name] = 0;
      applyDocs(name, snap.docs);
      if (!live && COLLECTIONS.every((c) => failures[c] === 0)) {
        live = true;
        status({ live: true });
      }
    };
    let dropped = false;
    const onError = (err) => {
      dropped = true;
      unsubs[name] = null;
      const code = codeOf(err);
      if (code === 'revoked') return markRevoked();
      if (stopped) return;
      if (!resubscribable(code)) {
        console.error(`[store] "${name}" subscription failed`, err);
        status({ error: storeError(code, MSG.loadFailed) });
        return;
      }
      failures[name] += 1;
      console.warn(`[store] "${name}" subscription dropped (${code || 'no code'}); trying again`, err);
      timers[name] = setTimeout(() => listen(name), retryDelay(failures[name]));
      // A single drop that heals at once goes unnoticed; a second one in a row is reported once.
      if (failures[name] >= 2 && live) {
        live = false;
        const loaded = COLLECTIONS.every((c) => lists[c] !== null);
        status(loaded ? { live: false } : { live: false, error: storeError(code || 'unavailable', MSG.loadFailed) });
      }
    };
    try {
      const unsub = db.collection(name).onSnapshot(onNext, onError);
      if (!dropped) unsubs[name] = unsub;
    } catch (err) {
      onError(err);
    }
  }
  COLLECTIONS.forEach(listen);

  // Back online or back on the page: retry the dropped subscriptions now rather than at the next backoff step.
  const revive = () => {
    if (stopped || revoked) return;
    for (const name of COLLECTIONS) if (unsubs[name] === null && timers[name]) listen(name);
  };
  const onVisibility = () => {
    if (globalThis.document?.visibilityState !== 'hidden') revive();
  };
  const hasWindow = typeof globalThis.addEventListener === 'function';
  if (hasWindow) {
    globalThis.addEventListener('online', revive);
    globalThis.addEventListener('pageshow', revive);
    globalThis.document?.addEventListener?.('visibilitychange', onVisibility);
  }

  // While a collection's live updates are down, read it once after this page's own write so the change shows.
  async function pull(name) {
    if (unsubs[name] !== null || stopped || revoked) return;
    try {
      const ref = db.collection(name);
      if (typeof ref.get !== 'function') return;
      const snap = await ref.get();
      if (unsubs[name] === null && !stopped) applyDocs(name, snap.docs);
    } catch (err) {
      console.warn(`[store] "${name}" could not be read again`, err);
    }
  }

  const enqueue = createWriteQueue();
  const isTransient = (code) => code === 'unavailable' || (code !== '' && !KNOWN_DB_CODES.has(code));

  async function checkWritable() {
    if (revoked) throw storeError('revoked', MSG.revoked);
    if (!canWrite && canWriteKnown) throw storeError('read_only', MSG.readOnly);
  }

  // Maps a failed write to { code, message } and learns "read-only" from an unexplained refusal.
  async function failure(err, op, path) {
    const code = codeOf(err) || 'unknown';
    if (code === 'revoked') markRevoked();
    if (code === 'invalid_argument') {
      // update() also rejects for a missing document, so look before concluding "not allowed".
      const exists = op === 'update' ? await db.doc(path).get().then((s) => s.exists, () => null) : true;
      if (exists === false) return storeError('not_found', MSG.notFound, err);
      if (exists === true && !canWriteKnown) {
        canWrite = false;
        canWriteKnown = true;
        status({ canWrite: false });
        return storeError('read_only', MSG.noPermission, err);
      }
    }
    return storeError(code, dbMessage(code, op === 'delete' ? '削除' : '保存'), err);
  }

  function write(path, op, task) {
    return enqueue(path, async () => {
      await checkWritable();
      try {
        return await retryOnce(task, isTransient, timing);
      } catch (err) {
        throw await failure(err, op, path);
      }
    });
  }

  const add = async (name, data) => {
    let ref;
    try {
      ref = db.collection(name).doc();
    } catch (err) {
      throw storeError('invalid_argument', dbMessage('invalid_argument', '保存'), err);
    }
    const now = Date.now();
    const body = { ...toBody(data), createdAt: now, updatedAt: now };
    await write(ref.path, 'set', () => ref.set(body));
    await pull(name);
    return ref.id;
  };
  const update = async (name, id, patch) => {
    const path = `${name}/${id}`;
    const body = toBody(patch);
    delete body.createdAt;
    body.updatedAt = Date.now();
    await write(path, 'update', () => db.doc(path).update(body));
    await pull(name);
  };
  const remove = async (name, id) => {
    const path = `${name}/${id}`;
    await write(path, 'delete', () => db.doc(path).delete());
    await pull(name);
  };

  // A restore: the whole document under its own id (set, not merged), with the times the backup gives it.
  const putRecord = async (name, id, data) => {
    checkTarget(name, id);
    const path = `${name}/${id}`;
    let ref;
    try {
      ref = db.doc(path);
    } catch (err) {
      throw storeError('invalid_argument', dbMessage('invalid_argument', '保存'), err);
    }
    const body = restoredBody(data);
    await write(path, 'set', () => ref.set(body));
    await pull(name);
  };

  const upload = async (blob, type) => {
    try {
      const res = await retryOnce(() => assets.upload(blob, { type }), (c) => c === 'store_unavailable', timing);
      return { id: res.id, url: res.url || `/_blob/${res.id}` };
    } catch (err) {
      const code = codeOf(err) || 'upstream_error';
      // Photos cannot be added on this page (assets.d.ts: like capability_disabled): stop offering it.
      if (UPLOADS_OFF.has(code) && !uploadsOff) {
        uploadsOff = true;
        status({ canUpload: false });
      }
      throw storeError(code, assetMessage(code, 'upload'), err);
    }
  };
  const requireUploads = async () => {
    if (!assets || typeof assets.upload !== 'function' || uploadsOff) throw storeError('not_granted', MSG.photoNotAllowed);
    await checkWritable();
  };

  const uploadPhoto = async (file) => {
    await requireUploads();
    const blob = await preparePhoto(file, { maxSide: 1600, quality: 0.82, rawLimit: MAX_UPLOAD_BYTES });
    return upload(blob, blob.type);
  };

  // What restorePhoto uploads for a photo of a backup: the very bytes when the assets store takes them as they are
  // (PNG, JPEG, WebP, GIF up to 20 MiB), else the JPEG uploadPhoto makes of it (the same bytes for the same photo, so
  // a restore run again can tell that the copy it made the first time is already there).
  const restoreCopy = async (blob) => {
    const type = typeof Blob !== 'undefined' && blob instanceof Blob ? imageType(blob) : '';
    if (PHOTO_TYPES.includes(type) && blob.size && blob.size <= MAX_UPLOAD_BYTES) return blob;
    return preparePhoto(blob, { maxSide: 1600, quality: 0.82, rawLimit: MAX_UPLOAD_BYTES });
  };
  const restorePhoto = async (blob) => {
    await requireUploads();
    const copy = await restoreCopy(blob);
    return upload(copy, imageType(copy));
  };

  // Which of these asset ids are still stored: the asset list, else a GET of each; null when neither answers.
  const existingPhotoIds = async (ids) => {
    const wanted = distinctIds(ids);
    if (!wanted.length) return new Set();
    if (assets && typeof assets.list === 'function') {
      try {
        const res = await retryOnce(() => assets.list(), (c) => c === 'store_unavailable', timing);
        if (Array.isArray(res?.assets)) {
          const stored = new Set(res.assets.map((a) => a?.id));
          return new Set(wanted.filter((id) => stored.has(id)));
        }
      } catch (err) {
        console.warn('[store] the asset list could not be read; asking for each photo instead', err);
      }
    }
    return probeBlobs(wanted);
  };

  const deletePhoto = async (id) => {
    if (!id) return;
    if (!assets || typeof assets.delete !== 'function') throw storeError('not_granted', MSG.photoNotAllowed);
    try {
      await retryOnce(() => assets.delete(id), (c) => c === 'store_unavailable', timing);
    } catch (err) {
      const code = codeOf(err) || 'upstream_error';
      throw storeError(code, assetMessage(code, 'delete'), err);
    }
  };

  return {
    kind: 'db',
    persistent: true,
    get canWrite() { return canWrite && !revoked; },
    get canUpload() { return !!assets && canWrite && !revoked && !uploadsOff; },
    get revoked() { return revoked; },
    subscribe: (cb) => subscribers.add(cb),
    getSnapshot,
    addRoom: (data) => add('rooms', data),
    updateRoom: (id, patch) => update('rooms', id, patch),
    deleteRoom: (id) => remove('rooms', id),
    addFurniture: (data) => add('furniture', data),
    updateFurniture: (id, patch) => update('furniture', id, patch),
    deleteFurniture: (id) => remove('furniture', id),
    addItem: (data) => add('items', data),
    updateItem: (id, patch) => update('items', id, patch),
    deleteItem: (id) => remove('items', id),
    async deleteItems(ids) {
      for (const id of ids || []) await remove('items', id);
    },
    addTemplate: (data) => add('templates', data),
    updateTemplate: (id, patch) => update('templates', id, patch),
    deleteTemplate: (id) => remove('templates', id),
    putRecord,
    uploadPhoto,
    deletePhoto,
    restorePhoto,
    restoreCopy,
    readPhoto: (id) => readBlob(id),
    existingPhotoIds,
    photoUrl: (id) => (id ? `/_blob/${id}` : ''),
    dispose() {
      stopped = true;
      for (const name of COLLECTIONS) {
        clearTimeout(timers[name]);
        try { unsubs[name]?.(); } catch { /* already gone */ }
      }
      if (hasWindow) {
        globalThis.removeEventListener('online', revive);
        globalThis.removeEventListener('pageshow', revive);
        globalThis.document?.removeEventListener?.('visibilitychange', onVisibility);
      }
      subscribers.clear();
    },
  };
}

// ------------------------------------------------------------------------------------- local mode

function safeLocalStorage() {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    const probe = '__shimai_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

function createLocalStore(storage, status) {
  const persistent = !!storage;
  const read = (key) => {
    try { return storage ? storage.getItem(key) : null; } catch { return null; }
  };
  const writeRaw = (key, value) => {
    if (!storage) return;
    storage.setItem(key, value); // throws on quota: callers translate
  };
  const removeRaw = (key) => {
    try { storage?.removeItem(key); } catch { /* ignore */ }
  };

  const empty = () => Object.fromEntries(COLLECTIONS.map((c) => [c, {}]));
  let data = empty();
  const records = Object.fromEntries(COLLECTIONS.map((c) => [c, new Map()]));
  const photoCache = new Map();

  function load() {
    const raw = read(LOCAL_KEY);
    const next = empty(); // data saved before a collection existed simply has none of it
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        for (const c of COLLECTIONS) if (isPlainObject(parsed?.[c])) next[c] = parsed[c];
      } catch (err) {
        console.error('[store] local data is unreadable; keeping a backup and starting empty', err);
        try { writeRaw(`${LOCAL_KEY}.broken`, raw); } catch { /* no room for a backup */ }
      }
    }
    data = next;
    for (const c of COLLECTIONS) {
      const old = records[c];
      const fresh = new Map();
      for (const [id, body] of Object.entries(data[c])) {
        if (!isPlainObject(body)) continue;
        const prev = old.get(id);
        const rec = { ...normalizeRecord(c, body), id };
        fresh.set(id, prev && JSON.stringify(prev) === JSON.stringify(rec) ? prev : deepFreeze(rec));
      }
      records[c] = fresh;
    }
  }
  load();

  let snapshot = null;
  const getSnapshot = () => (snapshot ??= Object.freeze({
    ready: true,
    rooms: Object.freeze(sortCollection('rooms', [...records.rooms.values()])),
    furniture: Object.freeze(sortCollection('furniture', [...records.furniture.values()])),
    items: Object.freeze(sortCollection('items', [...records.items.values()])),
    templates: Object.freeze(sortCollection('templates', [...records.templates.values()])),
  }));
  const subscribers = createSubscribers(getSnapshot);

  function commit(name, id, body) {
    const next = { ...data, [name]: { ...data[name] } };
    if (body) next[name][id] = body;
    else delete next[name][id];
    try {
      writeRaw(LOCAL_KEY, JSON.stringify(next));
    } catch (err) {
      throw storeError('quota_exceeded', MSG.localQuota, err);
    }
    data = next;
    if (body) records[name].set(id, deepFreeze({ ...normalizeRecord(name, body), id }));
    else records[name].delete(id);
    snapshot = null;
    subscribers.emit();
  }

  if (storage && storage === globalThis.localStorage && typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('storage', (e) => {
      if (e.key !== LOCAL_KEY && e.key !== null) return;
      load();
      snapshot = null;
      subscribers.emit();
    });
  }

  const add = async (name, payload) => {
    const id = newId();
    const now = Date.now();
    commit(name, id, { ...toBody(payload), createdAt: now, updatedAt: now });
    return id;
  };
  const update = async (name, id, patch) => {
    const cur = data[name][id];
    if (!cur) throw storeError('not_found', MSG.notFound);
    const body = toBody(patch);
    delete body.createdAt;
    commit(name, id, mergeDeep(cur, { ...body, updatedAt: Date.now() }));
  };
  const remove = async (name, id) => {
    if (data[name][id]) commit(name, id, null);
  };

  // A photo kept on this device (≤ 800 px) under `photoId` when given, else under a new id.
  const keepPhoto = async (file, photoId = null) => {
    const blob = await preparePhoto(file, { maxSide: 800, quality: 0.8, rawLimit: MAX_LOCAL_RAW_BYTES });
    const url = await blobToDataUrl(blob);
    const id = photoId ?? `local_${newId()}${newId()}`;
    try {
      writeRaw(PHOTO_PREFIX + id, url);
    } catch (err) {
      throw storeError('quota_exceeded', MSG.localQuota, err);
    }
    photoCache.set(id, url);
    return { id, url };
  };
  const uploadPhoto = (file) => keepPhoto(file);
  const photoUrl = (id) => {
    if (!id) return '';
    if (!photoCache.has(id)) {
      const url = read(PHOTO_PREFIX + id);
      if (!url) return '';
      photoCache.set(id, url);
    }
    return photoCache.get(id);
  };
  // Stored = its key is on this device (another tab may have deleted it since this page cached it); without
  // localStorage the page's own memory is all there is.
  const hasPhoto = (id) => (storage ? read(PHOTO_PREFIX + id) !== null : photoCache.has(id));

  return {
    kind: 'local',
    persistent,
    canWrite: true,
    canUpload: true,
    revoked: false,
    subscribe: (cb) => subscribers.add(cb),
    getSnapshot,
    addRoom: (d) => add('rooms', d),
    updateRoom: (id, p) => update('rooms', id, p),
    deleteRoom: (id) => remove('rooms', id),
    addFurniture: (d) => add('furniture', d),
    updateFurniture: (id, p) => update('furniture', id, p),
    deleteFurniture: (id) => remove('furniture', id),
    addItem: (d) => add('items', d),
    updateItem: (id, p) => update('items', id, p),
    deleteItem: (id) => remove('items', id),
    async deleteItems(ids) {
      for (const id of ids || []) await remove('items', id);
    },
    addTemplate: (d) => add('templates', d),
    updateTemplate: (id, p) => update('templates', id, p),
    deleteTemplate: (id) => remove('templates', id),
    async putRecord(name, id, body) {
      checkTarget(name, id);
      commit(name, id, restoredBody(body));
    },
    uploadPhoto,
    async deletePhoto(id) {
      if (!id) return;
      photoCache.delete(id);
      removeRaw(PHOTO_PREFIX + id);
    },
    // A backup's photo is kept on this device like any other (≤ 800 px), under the backup's own id while that one
    // is free here: the same restore run again then finds it stored instead of keeping a second copy.
    restorePhoto: (blob, { id = null } = {}) => keepPhoto(blob, isPhotoId(id) && !hasPhoto(id) ? id : null),
    async readPhoto(id) {
      return isPhotoId(id) ? dataUrlToBlob(photoUrl(id)) : null;
    },
    async existingPhotoIds(ids) {
      return new Set(distinctIds(ids).filter(hasPhoto));
    },
    photoUrl,
    dispose() { subscribers.clear(); },
  };
}

// db `update` semantics: nested plain objects merge, everything else (arrays included) replaces.
function mergeDeep(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isPlainObject(v) && isPlainObject(base[k]) ? mergeDeep(base[k], v) : v;
  }
  return out;
}
